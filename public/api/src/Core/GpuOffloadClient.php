<?php

declare(strict_types=1);

namespace App\Core;

class GpuOffloadClient
{
    private string $workerUrl = '';
    private string $token = '';
    private bool $enabled = false;

    public function __construct()
    {
        $url = trim((string) (getenv('GPU_WORKER_URL') ?: ''));
        $token = trim((string) (getenv('GPU_WORKER_TOKEN') ?: ''));
        $enabledEnv = getenv('GPU_WORKER_ENABLED');

        // Подтягиваем настройки из БД (если заданы в таблице settings)
        try {
            $db = Database::getInstance();
            $dbEnabled = $db->fetchColumn("SELECT setting_value FROM settings WHERE setting_key = 'gpu_worker_enabled'");
            $dbUrl = $db->fetchColumn("SELECT setting_value FROM settings WHERE setting_key = 'gpu_worker_url'");
            $dbToken = $db->fetchColumn("SELECT setting_value FROM settings WHERE setting_key = 'gpu_worker_token'");

            if ($dbUrl !== false && trim((string) $dbUrl) !== '') {
                $url = trim((string) $dbUrl);
            }
            if ($dbToken !== false && trim((string) $dbToken) !== '') {
                $token = trim((string) $dbToken);
            }
            if ($dbEnabled !== false && $dbEnabled !== null && $dbEnabled !== '') {
                $this->enabled = in_array(strtolower((string) $dbEnabled), ['1', 'true', 'yes', 'on'], true);
            } else {
                $this->enabled = $enabledEnv !== false
                    ? in_array(strtolower((string) $enabledEnv), ['1', 'true', 'yes', 'on'], true)
                    : ($url !== '');
            }
        } catch (\Throwable) {
            $this->enabled = ($url !== '');
        }

        $this->workerUrl = rtrim($url, '/');
        $this->token = $token;
    }

    public function isAvailable(): bool
    {
        if (!$this->enabled || $this->workerUrl === '' || !function_exists('curl_init')) {
            return false;
        }

        $ch = curl_init($this->workerUrl . '/status');
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 2,
            CURLOPT_TIMEOUT        => 3,
            CURLOPT_HTTPHEADER     => ['X-Worker-Token: ' . $this->token],
        ]);

        $raw = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if ($raw === false || $code !== 200) {
            return false;
        }

        $data = json_decode((string) $raw, true);
        return is_array($data) && !empty($data['ready']);
    }

    /**
     * Выгрузка разделения на минус + а-капеллу + MIDI на GPU-агент.
     * Возвращает массив данных (как separate_and_midi.py) или null при откате на CPU.
     */
    public function separateAndMidi(
        string $inputMp3Path,
        string $musicDir,
        string $midiOutPath,
        string $prefix,
        string $minusBitrate,
        string $vocalsBitrate
    ): ?array {
        if (!$this->isAvailable()) {
            return null;
        }

        $tmpZip = tempnam(sys_get_temp_dir(), 'gpu_sep_') . '.zip';
        $fp = fopen($tmpZip, 'wb');
        if (!$fp) {
            return null;
        }

        $ch = curl_init($this->workerUrl . '/separate');
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_FILE           => $fp,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_TIMEOUT        => 180,
            CURLOPT_HTTPHEADER     => ['X-Worker-Token: ' . $this->token],
            CURLOPT_POSTFIELDS     => [
                'audio'          => new \CURLFile($inputMp3Path, 'audio/mpeg', basename($inputMp3Path)),
                'prefix'         => $prefix,
                'minus_bitrate'  => $minusBitrate,
                'vocals_bitrate' => $vocalsBitrate,
            ],
        ]);

        $ok = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        fclose($fp);

        if ($ok === false || $code !== 200 || !file_exists($tmpZip) || filesize($tmpZip) < 100) {
            @unlink($tmpZip);
            return null;
        }

        $zip = new \ZipArchive();
        if ($zip->open($tmpZip) !== true) {
            @unlink($tmpZip);
            return null;
        }

        $metaRaw = $zip->getFromName('meta.json');
        $meta = $metaRaw ? json_decode($metaRaw, true) : null;
        if (!is_array($meta) || empty($meta['minus_file']) || empty($meta['vocals_file'])) {
            $zip->close();
            @unlink($tmpZip);
            return null;
        }

        $minusBin = $zip->getFromName($meta['minus_file']);
        $vocalsBin = $zip->getFromName($meta['vocals_file']);
        $midiBin = $zip->getFromName('output.mid');
        $zip->close();
        @unlink($tmpZip);

        if ($minusBin === false || $vocalsBin === false) {
            return null;
        }

        file_put_contents($musicDir . DIRECTORY_SEPARATOR . $meta['minus_file'], $minusBin);
        file_put_contents($musicDir . DIRECTORY_SEPARATOR . $meta['vocals_file'], $vocalsBin);
        if ($midiBin !== false) {
            file_put_contents($midiOutPath, $midiBin);
        }

        return $meta;
    }

    /**
     * Выгрузка синхронизации Whisper eLRC на GPU-агент.
     * Возвращает массив данных (как align_lyrics.py) или null при откате на CPU.
     */
    public function alignLyrics(
        string $vocalsPath,
        string $outputLrcPath,
        string $lyricsText,
        string $modelSize,
        string $language,
        array $options = []
    ): ?array {
        if (!$this->isAvailable()) {
            return null;
        }

        $ch = curl_init($this->workerUrl . '/align');
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_TIMEOUT        => 120,
            CURLOPT_HTTPHEADER     => ['X-Worker-Token: ' . $this->token],
            CURLOPT_POSTFIELDS     => [
                'audio'            => new \CURLFile($vocalsPath, 'audio/mpeg', basename($vocalsPath)),
                'lyrics_text'      => $lyricsText,
                'model'            => $modelSize,
                'language'         => $language,
                'auto_shift'       => !empty($options['auto_shift']) ? '1' : '0',
                'first_line_start' => isset($options['first_line_start']) ? (string) $options['first_line_start'] : '',
                'initial_prompt'   => trim((string) ($options['initial_prompt'] ?? '')),
            ],
        ]);

        $raw = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if ($raw === false || $code !== 200) {
            return null;
        }

        $res = json_decode((string) $raw, true);
        if (!is_array($res) || empty($res['success']) || !is_array($res['data'])) {
            return null;
        }

        $data = $res['data'];
        if (!empty($data['lrc_content'])) {
            file_put_contents($outputLrcPath, (string) $data['lrc_content']);
        } elseif (!file_exists($outputLrcPath)) {
            return null;
        }

        return $data;
    }
}
