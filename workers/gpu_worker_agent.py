import asyncio
import json
import logging
from logging.handlers import RotatingFileHandler
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import traceback
from typing import Optional
import zipfile

from fastapi import FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
import uvicorn

# === Настройка ротируемого лога (обязательно до перенаправления stdout/stderr) ===
WORKERS_DIR = Path(__file__).resolve().parent
LOG_FILE = WORKERS_DIR / "gpu_agent.log"

log_handler = RotatingFileHandler(
    LOG_FILE, maxBytes=2 * 1024 * 1024, backupCount=3, encoding="utf-8"
)
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    handlers=[log_handler],
)


class _LogWriter:
    def __init__(self, level_fn):
        self.level_fn = level_fn

    def write(self, msg: str):
        msg = msg.strip()
        if msg:
            self.level_fn(msg)

    def flush(self):
        pass


if sys.stdout is None:
    sys.stdout = _LogWriter(logging.info)
if sys.stderr is None:
    sys.stderr = _LogWriter(logging.error)

# === Основные настройки агента ===
API_TOKEN = os.getenv("GPU_WORKER_TOKEN", "16c43dfdad428b84a738cb07cc7098afb80b5c266fb9cc3037d8c17155d35275a1b22b4227211eaf3df4e3846938efe60e77eade051492f07e7083847b7d57a7")
MIN_FREE_VRAM_MB = int(os.getenv("MIN_FREE_VRAM_MB", "5120"))   # >= 5 ГБ свободной VRAM
MAX_GPU_UTIL_PCT = int(os.getenv("MAX_GPU_UTIL_PCT", "40"))     # <= 40% загрузки ядра GPU
PORT = int(os.getenv("GPU_WORKER_PORT", "8090"))

# Процессы тяжёлых игр и локальных LLM (срабатывают только при потреблении > 1500 МБ VRAM)
BUSY_PROCESS_KEYWORDS = (
    "ollama", "lmstudio", "lm-studio", "koboldcpp", "text-generation",
    "cyberpunk", "cs2.exe", "dota2.exe", "gta5.exe", "witcher3.exe", "rdr2.exe", "tlou"
)

MODEL_DIR = WORKERS_DIR / "models_cache"
FFMPEG_BIN = os.getenv("FFMPEG_PATH") or shutil.which("ffmpeg") or "ffmpeg"

app = FastAPI(title="MMGames RTX GPU Worker")
gpu_lock = asyncio.Lock()


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    err_trace = traceback.format_exc()
    logging.error(f"ERROR on {request.method} {request.url.path}:\n{err_trace}")
    return JSONResponse(status_code=500, content={"detail": str(exc), "trace": err_trace})


def verify_token(x_worker_token: Optional[str]) -> None:
    if API_TOKEN and x_worker_token != API_TOKEN:
        raise HTTPException(status_code=401, detail="Invalid X-Worker-Token")


def check_gpu_health() -> dict:
    if gpu_lock.locked():
        return {"ready": False, "reason": "worker_busy_processing"}

    try:
        out = subprocess.check_output(
            [
                "nvidia-smi",
                "--query-gpu=memory.free,memory.total,utilization.gpu,name",
                "--format=csv,noheader,nounits",
            ],
            encoding="utf-8",
            timeout=3,
        ).strip()
        first_line = out.splitlines()[0]
        free_mb, total_mb, util_pct, gpu_name = [x.strip() for x in first_line.split(",")]
        free_mb = int(free_mb)
        total_mb = int(total_mb)
        util_pct = int(util_pct)
    except Exception as e:
        return {"ready": False, "reason": f"nvidia_smi_error: {e}"}

    if free_mb < MIN_FREE_VRAM_MB:
        return {
            "ready": False,
            "reason": f"low_vram ({free_mb}MB < {MIN_FREE_VRAM_MB}MB)",
            "free_vram_mb": free_mb,
            "gpu_util": util_pct,
        }

    if util_pct > MAX_GPU_UTIL_PCT:
        return {
            "ready": False,
            "reason": f"high_gpu_util ({util_pct}% > {MAX_GPU_UTIL_PCT}%)",
            "free_vram_mb": free_mb,
            "gpu_util": util_pct,
        }

    # Проверка активных GPU-процессов (только по имени .exe и если занято > 1500 МБ VRAM)
    try:
        apps_out = subprocess.check_output(
            ["nvidia-smi", "--query-compute-apps=process_name,used_memory", "--format=csv,noheader,nounits"],
            encoding="utf-8",
            timeout=3,
        ).strip()
        for line in apps_out.splitlines():
            parts = [p.strip() for p in line.split(",")]
            if not parts:
                continue
            exe_name = Path(parts[0]).name.lower()
            used_mem = int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else 0
            if used_mem > 1500 and any(kw in exe_name for kw in BUSY_PROCESS_KEYWORDS):
                return {
                    "ready": False,
                    "reason": f"heavy_gpu_app_running: {exe_name} ({used_mem}MB)",
                    "free_vram_mb": free_mb,
                    "gpu_util": util_pct,
                }
    except Exception:
        pass

    return {
        "ready": True,
        "reason": "ok",
        "gpu": gpu_name,
        "free_vram_mb": free_mb,
        "total_vram_mb": total_mb,
        "gpu_util": util_pct,
    }


def run_cli_json(script_name: str, args: list[str]) -> dict:
    script_path = str(WORKERS_DIR / script_name)
    cmd = [sys.executable, script_path, *args]
    env = os.environ.copy()
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUTF8"] = "1"

    # Гарантированно добавляем папки с ffmpeg и torch\lib в PATH дочернего процесса
    extra_paths = []
    if Path(FFMPEG_BIN).is_file():
        extra_paths.append(str(Path(FFMPEG_BIN).parent))
    torch_lib = Path(sys.executable).parent / "Lib" / "site-packages" / "torch" / "lib"
    if torch_lib.is_dir():
        extra_paths.append(str(torch_lib))

    current_path = env.get("PATH", "")
    for p in extra_paths:
        if p.lower() not in current_path.lower():
            current_path = p + os.pathsep + current_path
    env["PATH"] = current_path

    proc = subprocess.run(
        cmd,
        cwd=str(WORKERS_DIR),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
    )

    raw_out = (proc.stdout or "").strip()
    payload = None
    for candidate in [raw_out, *reversed(raw_out.splitlines())]:
        candidate = candidate.strip()
        if candidate.startswith("{") and candidate.endswith("}"):
            try:
                payload = json.loads(candidate)
                break
            except Exception:
                continue

    if not isinstance(payload, dict):
        raise RuntimeError(
            f"{script_name} invalid JSON (exit={proc.returncode}): stdout={raw_out[-400:]!r} stderr={(proc.stderr or '')[-500:]}"
        )

    if not payload.get("success"):
        raise RuntimeError(payload.get("error") or f"{script_name} failed")
    return payload.get("data") or {}


@app.get("/status")
async def status(x_worker_token: Optional[str] = Header(default=None)):
    verify_token(x_worker_token)
    return check_gpu_health()


@app.post("/separate")
async def separate_endpoint(
    audio: UploadFile = File(...),
    prefix: str = Form("gpu_track"),
    minus_bitrate: str = Form("192k"),
    vocals_bitrate: str = Form("128k"),
    x_worker_token: Optional[str] = Header(default=None),
):
    verify_token(x_worker_token)
    health = check_gpu_health()
    if not health.get("ready"):
        return JSONResponse(status_code=503, content=health)

    async with gpu_lock:
        tmp_dir = Path(tempfile.mkdtemp(prefix="gpu_sep_"))
        try:
            in_ext = Path(audio.filename or "input.mp3").suffix or ".mp3"
            in_path = tmp_dir / f"input{in_ext}"
            with in_path.open("wb") as f:
                shutil.copyfileobj(audio.file, f)

            out_dir = tmp_dir / "out"
            out_dir.mkdir()
            midi_path = out_dir / f"auto_{prefix}.mid"

            data = await asyncio.to_thread(
                run_cli_json,
                "separate_and_midi.py",
                [
                    "--input", str(in_path),
                    "--music-dir", str(out_dir),
                    "--midi-path", str(midi_path),
                    "--prefix", prefix,
                    "--model-dir", str(MODEL_DIR),
                    "--ffmpeg", FFMPEG_BIN,
                    "--minus-bitrate", minus_bitrate,
                    "--vocals-bitrate", vocals_bitrate,
                ],
            )

            zip_path = tmp_dir / "result.zip"
            with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_STORED) as zf:
                zf.writestr("meta.json", json.dumps(data, ensure_ascii=False))
                minus_f = out_dir / data["minus_file"]
                vocals_f = out_dir / data["vocals_file"]
                if minus_f.exists():
                    zf.write(minus_f, arcname=data["minus_file"])
                if vocals_f.exists():
                    zf.write(vocals_f, arcname=data["vocals_file"])
                if midi_path.exists():
                    zf.write(midi_path, arcname="output.mid")

            return FileResponse(
                path=str(zip_path),
                media_type="application/zip",
                filename="separate_result.zip",
                background=None,
            )
        except Exception as e:
            logging.error(f"Separate failed:\n{traceback.format_exc()}")
            raise HTTPException(status_code=500, detail=str(e))
        finally:
            asyncio.get_running_loop().call_later(15, shutil.rmtree, tmp_dir, True)


@app.post("/align")
async def align_endpoint(
    audio: UploadFile = File(...),
    lyrics_text: str = Form(""),
    model: str = Form("small"),
    language: str = Form("auto"),
    auto_shift: str = Form("0"),
    first_line_start: str = Form(""),
    initial_prompt: str = Form(""),
    x_worker_token: Optional[str] = Header(default=None),
):
    verify_token(x_worker_token)
    health = check_gpu_health()
    if not health.get("ready"):
        return JSONResponse(status_code=503, content=health)

    async with gpu_lock:
        tmp_dir = Path(tempfile.mkdtemp(prefix="gpu_align_"))
        try:
            in_ext = Path(audio.filename or "vocals.mp3").suffix or ".mp3"
            in_path = tmp_dir / f"audio{in_ext}"
            with in_path.open("wb") as f:
                shutil.copyfileobj(audio.file, f)

            out_lrc = tmp_dir / "aligned.lrc"
            args = [
                "--vocals", str(in_path),
                "--output-lrc", str(out_lrc),
                "--model", model,
                "--model-dir", str(MODEL_DIR),
                "--language", language,
            ]
            if auto_shift == "1":
                args.append("--auto-shift")
            if first_line_start != "":
                args.extend(["--first-line-start", first_line_start])
            if initial_prompt.strip():
                args.extend(["--initial-prompt", initial_prompt.strip()])
            if lyrics_text.strip():
                txt_path = tmp_dir / "source.txt"
                txt_path.write_text(lyrics_text, encoding="utf-8")
                args.extend(["--lyrics-file", str(txt_path)])

            data = await asyncio.to_thread(run_cli_json, "align_lyrics.py", args)
            if out_lrc.exists() and "lrc_content" not in data:
                data["lrc_content"] = out_lrc.read_text(encoding="utf-8")

            return JSONResponse(content={"success": True, "data": data})
        except Exception as e:
            logging.error(f"Align failed:\n{traceback.format_exc()}")
            raise HTTPException(status_code=500, detail=str(e))
        finally:
            shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=PORT, log_config=None)
