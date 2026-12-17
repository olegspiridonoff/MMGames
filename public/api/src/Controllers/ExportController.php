<?php
/**
 * ExportController — Экспорт данных для печати (бланки квиза, билеты лото).
 */

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Core\Response;
use App\Core\Database;

class ExportController
{
    /**
     * GET /api/v1/export/quiz-blanks/{session_id}
     * Данные для печати бланков ответов квиза (А6, 4 на А4).
     */
    public function quizBlanks(Request $request, int $session_id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM quiz_sessions WHERE id = :id', [':id' => $session_id]);
        if (!$session) {
            Response::notFound('Quiz session not found');
            return;
        }

        $rounds = $db->fetchAll(
            'SELECT * FROM quiz_session_rounds WHERE quiz_session_id = :id ORDER BY sort_order',
            [':id' => $session_id]
        );

        $blanksData = [
            'session_name' => $session['name'],
            'session_type' => $session['type'],
            'rounds'       => [],
        ];

        foreach ($rounds as $round) {
            $questionCount = (int) $db->fetchColumn(
                'SELECT COUNT(*) FROM quiz_session_questions WHERE quiz_session_round_id = :id',
                [':id' => $round['id']]
            );

            $blanksData['rounds'][] = [
                'round_number'   => $round['round_number'],
                'round_name'     => $round['round_name'],
                'question_count' => $questionCount,
            ];
        }

        // Если запрошен HTML — генерируем
        $format = $request->query('format', 'json');
        if ($format === 'html') {
            $html = $this->generateQuizBlanksHtml($blanksData);
            Response::html($html);
            return;
        }

        Response::success($blanksData);
    }

    /**
     * GET /api/v1/export/lotto-cards/{session_id}
     * Данные для печати билетов лото (А5, 2 на А4, сетка 6×5).
     */
    public function lottoCards(Request $request, int $session_id): void
    {
        $db = Database::getInstance();

        $session = $db->fetch('SELECT * FROM lotto_sessions WHERE id = :id', [':id' => $session_id]);
        if (!$session) {
            Response::notFound('Lotto session not found');
            return;
        }

        $cards = $db->fetchAll(
            'SELECT card_number, numbers_grid FROM lotto_cards WHERE lotto_session_id = :id ORDER BY card_number',
            [':id' => $session_id]
        );

        foreach ($cards as &$card) {
            $card['numbers_grid'] = json_decode($card['numbers_grid'], true);
        }

        $format = $request->query('format', 'json');
        if ($format === 'html') {
            $html = $this->generateLottoCardsHtml($session['name'], $cards);
            Response::html($html);
            return;
        }

        Response::success([
            'session_name' => $session['name'],
            'session_type' => $session['type'],
            'cards'        => $cards,
        ]);
    }

    /**
     * GET /api/v1/export/jeopardy/{pack_id}
     * Экспорт пакета «Своей игры».
     */
    public function jeopardyPack(Request $request, int $pack_id): void
    {
        $db = Database::getInstance();

        $pack = $db->fetch('SELECT * FROM jeopardy_packs WHERE id = :id', [':id' => $pack_id]);
        if (!$pack) {
            Response::notFound('Jeopardy pack not found');
            return;
        }

        $topics = $db->fetchAll(
            'SELECT * FROM jeopardy_topics WHERE jeopardy_pack_id = :id ORDER BY sort_order',
            [':id' => $pack_id]
        );

        foreach ($topics as &$topic) {
            $topic['questions'] = $db->fetchAll(
                'SELECT * FROM jeopardy_questions WHERE jeopardy_topic_id = :id ORDER BY value',
                [':id' => $topic['id']]
            );
        }
        $pack['topics'] = $topics;

        Response::success($pack);
    }

    // ============================================================
    // Генерация HTML для печати
    // ============================================================

    /**
     * Сгенерировать HTML бланков квиза (А6, 4 на А4).
     */
    private function generateQuizBlanksHtml(array $data): string
    {
        $roundsHtml = '';
        foreach ($data['rounds'] as $round) {
            $linesHtml = '';
            for ($i = 1; $i <= $round['question_count']; $i++) {
                $linesHtml .= '<div class="answer-line"><span class="number">' . $i . '.</span><span class="line"></span></div>';
            }
            $roundsHtml .= '<div class="round-section"><div class="round-title">Раунд ' . $round['round_number'] . ': ' . htmlspecialchars($round['round_name']) . '</div>' . $linesHtml . '</div>';
        }

        $cardHtml = '<div class="quiz-blank-card"><div class="team-name">Команда: ____________________ №: ______</div>' . $roundsHtml . '</div>';

        // 4 карточки на лист
        $cardsHtml = str_repeat($cardHtml, 4);

        return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Бланки квиза — ' . htmlspecialchars($data['session_name']) . '</title><style>' . $this->getQuizPrintCss() . '</style></head><body><div class="print-quiz-blanks">' . $cardsHtml . '</div></body></html>';
    }

    /**
     * Сгенерировать HTML билетов лото (А5, 2 на А4).
     */
    private function generateLottoCardsHtml(string $sessionName, array $cards): string
    {
        $cardsHtml = '';
        foreach ($cards as $card) {
            $gridHtml = '';
            $grid = $card['numbers_grid'];

            // Сетка 6 столбцов × 5 строк
            for ($row = 0; $row < 5; $row++) {
                for ($col = 0; $col < 6; $col++) {
                    $number = $grid[$col][$row] ?? 0;
                    $gridHtml .= '<div class="grid-cell">' . ($number > 0 ? str_pad((string) $number, 2, '0', STR_PAD_LEFT) : '') . '</div>';
                }
            }

            $cardsHtml .= '<div class="lotto-card"><div class="card-header">🎵 ' . htmlspecialchars($sessionName) . '</div><div class="card-number">Билет № ' . str_pad((string) $card['card_number'], 3, '0', STR_PAD_LEFT) . '</div><div class="grid">' . $gridHtml . '</div></div>';
        }

        return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Билеты лото — ' . htmlspecialchars($sessionName) . '</title><style>' . $this->getLottoPrintCss() . '</style></head><body><div class="print-lotto-cards">' . $cardsHtml . '</div></body></html>';
    }

    /**
     * CSS для печати бланков квиза.
     */
    private function getQuizPrintCss(): string
    {
        return '@page{size:A4 portrait;margin:10mm}body{margin:0;padding:0;font-family:Arial,sans-serif}.print-quiz-blanks{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;gap:0;width:190mm;height:277mm}.quiz-blank-card{width:95mm;height:138mm;padding:5mm;border:1px dashed #ccc;page-break-inside:avoid;box-sizing:border-box}.quiz-blank-card .team-name{font-size:14pt;font-weight:bold;border-bottom:2px solid #000;padding-bottom:3mm;margin-bottom:3mm}.quiz-blank-card .round-section{margin-bottom:3mm}.quiz-blank-card .round-title{font-size:10pt;font-weight:bold;text-decoration:underline}.quiz-blank-card .answer-line{display:flex;align-items:baseline;margin:2mm 0;font-size:10pt}.quiz-blank-card .answer-line .number{width:8mm;font-weight:bold}.quiz-blank-card .answer-line .line{flex:1;border-bottom:1px solid #999;height:6mm}';
    }

    /**
     * CSS для печати билетов лото.
     */
    private function getLottoPrintCss(): string
    {
        return '@page{size:A4 portrait;margin:10mm}body{margin:0;padding:0;font-family:Arial,sans-serif}.print-lotto-cards{display:flex;flex-direction:column;gap:3mm;width:190mm}.lotto-card{width:148mm;height:135mm;padding:5mm;border:2px solid #000;page-break-inside:avoid;box-sizing:border-box;position:relative}.lotto-card .card-header{text-align:center;font-size:12pt;font-weight:bold;margin-bottom:3mm}.lotto-card .card-number{position:absolute;top:3mm;right:5mm;font-size:8pt;color:#666}.lotto-card .grid{display:grid;grid-template-columns:repeat(6,1fr);grid-template-rows:repeat(5,1fr);gap:1mm;width:100%;height:105mm}.lotto-card .grid-cell{display:flex;align-items:center;justify-content:center;border:1.5px solid #333;font-size:16pt;font-weight:bold;border-radius:2mm;background:#fff}';
    }
}
