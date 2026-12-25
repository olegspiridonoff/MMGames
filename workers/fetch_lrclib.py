import argparse
import json
import os
import re
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="Search lyrics/LRC via syncedlyrics (LRCLIB)")
    parser.add_argument("--query", required=True, help="Search query: Artist - Title")
    parser.add_argument("--cache-dir", default="", help="Optional cache dir")
    args = parser.parse_args()

    query = args.query.strip()
    if not query:
        print(json.dumps({"success": False, "error": "Пустой поисковый запрос"}, ensure_ascii=False))
        return 1

    if args.cache_dir:
        os.makedirs(args.cache_dir, exist_ok=True)
        os.environ["HOME"] = args.cache_dir
        os.environ["USERPROFILE"] = args.cache_dir

    try:
        import syncedlyrics
    except ImportError as exc:
        print(
            json.dumps(
                {
                    "success": False,
                    "error": f"Модуль syncedlyrics не установлен в Python: {exc}. Выполните: pip install syncedlyrics",
                },
                ensure_ascii=False,
            )
        )
        return 2

    try:
        # Сначала пробуем получить синхронизированный LRC (приоритет провайдера lrclib)
        lrc_text = syncedlyrics.search(query, synced_only=True, providers=["Lrclib"])
        if not lrc_text:
            lrc_text = syncedlyrics.search(query, synced_only=True)

        is_synced = True
        if not lrc_text:
            # Если таймкодов нет, ищем обычный текст песни
            lrc_text = syncedlyrics.search(query, plain_only=True, providers=["Lrclib"])
            if not lrc_text:
                lrc_text = syncedlyrics.search(query, plain_only=True)
            is_synced = False

        if not lrc_text or not str(lrc_text).strip():
            print(
                json.dumps(
                    {
                        "success": True,
                        "data": {
                            "found": False,
                            "query": query,
                            "lrc": "",
                            "is_synced": False,
                        },
                    },
                    ensure_ascii=False,
                )
            )
            return 0

        cleaned = str(lrc_text).strip()
        has_tags = bool(re.search(r"\[\d{1,3}:\d{2}(?:[.,]\d{1,3})?\]", cleaned))

        print(
            json.dumps(
                {
                    "success": True,
                    "data": {
                        "found": True,
                        "query": query,
                        "lrc": cleaned,
                        "is_synced": is_synced or has_tags,
                    },
                },
                ensure_ascii=False,
            )
        )
        return 0
    except Exception as exc:
        print(json.dumps({"success": False, "error": f"Ошибка поиска LRCLIB: {exc}"}, ensure_ascii=False))
        return 3


if __name__ == "__main__":
    sys.exit(main())
