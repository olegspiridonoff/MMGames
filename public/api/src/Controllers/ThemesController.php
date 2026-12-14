<?php
/**
 * ThemesController — CRUD для тематик/категорий.
 */

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Core\Response;
use App\Core\Database;

class ThemesController
{
    /**
     * GET /api/v1/themes
     * Список всех тематик.
     */
    public function index(Request $request): void
    {
        $db = Database::getInstance();

        $activeOnly = $request->query('active');
        $sort = $request->query('sort', 'sort_order');

        $sql = 'SELECT * FROM themes';
        $params = [];

        if ($activeOnly !== null) {
            $sql .= ' WHERE is_active = :active';
            $params[':active'] = (int) $activeOnly;
        }

        $allowedSorts = ['sort_order', 'name', 'created_at'];
        $sortField = in_array($sort, $allowedSorts, true) ? $sort : 'sort_order';
        $sql .= " ORDER BY {$sortField} ASC";

        $themes = $db->fetchAll($sql, $params);

        Response::success($themes);
    }

    /**
     * GET /api/v1/themes/{id}
     * Получить одну тематику.
     */
    public function show(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $theme = $db->fetch('SELECT * FROM themes WHERE id = :id', [':id' => $id]);

        if (!$theme) {
            Response::notFound('Theme not found');
            return;
        }

        // Подсчитываем количество треков и фильмов
        $trackCount = (int) $db->fetchColumn(
            'SELECT COUNT(*) FROM music_track_themes WHERE theme_id = :id',
            [':id' => $id]
        );

        $movieCount = (int) $db->fetchColumn(
            'SELECT COUNT(*) FROM movie_themes WHERE theme_id = :id',
            [':id' => $id]
        );

        $theme['track_count'] = $trackCount;
        $theme['movie_count'] = $movieCount;

        Response::success($theme);
    }

    /**
     * POST /api/v1/themes
     * Создать новую тематику.
     */
    public function store(Request $request): void
    {
        $db = Database::getInstance();

        $name = trim((string) $request->input('name', ''));
        $slug = trim((string) $request->input('slug', ''));
        $description = $request->input('description');
        $color = trim((string) $request->input('color', '#3B82F6'));
        $icon = $request->input('icon');
        $sortOrder = (int) $request->input('sort_order', 0);

        // Валидация
        if (empty($name)) {
            Response::error('Theme name is required', 422);
            return;
        }

        // Генерируем slug, если не указан
        if (empty($slug)) {
            $slug = $this->generateSlug($name);
        }

        // Проверяем уникальность slug
        $existing = $db->fetch('SELECT id FROM themes WHERE slug = :slug', [':slug' => $slug]);
        if ($existing) {
            Response::error('Theme with this slug already exists', 422);
            return;
        }

        // Валидация цвета (HEX формат)
        if (!preg_match('/^#[0-9A-Fa-f]{6}$/', $color)) {
            $color = '#3B82F6';
        }

        $id = $db->insert(
            'INSERT INTO themes (name, slug, description, color, icon, sort_order) 
             VALUES (:name, :slug, :description, :color, :icon, :sort_order)',
            [
                ':name'        => $name,
                ':slug'        => $slug,
                ':description' => $description,
                ':color'       => $color,
                ':icon'        => $icon,
                ':sort_order'  => $sortOrder,
            ]
        );

        $theme = $db->fetch('SELECT * FROM themes WHERE id = :id', [':id' => $id]);

        Response::created($theme);
    }

    /**
     * PUT /api/v1/themes/{id}
     * Обновить тематику.
     */
    public function update(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $theme = $db->fetch('SELECT * FROM themes WHERE id = :id', [':id' => $id]);
        if (!$theme) {
            Response::notFound('Theme not found');
            return;
        }

        // Собираем поля для обновления
        $updates = [];
        $params = [':id' => $id];

        $name = $request->input('name');
        if ($name !== null) {
            $name = trim((string) $name);
            if (empty($name)) {
                Response::error('Theme name cannot be empty', 422);
                return;
            }
            $updates[] = 'name = :name';
            $params[':name'] = $name;
        }

        $slug = $request->input('slug');
        if ($slug !== null) {
            $slug = trim((string) $slug);
            if (empty($slug)) {
                $slug = $this->generateSlug($name ?? $theme['name']);
            }
            // Проверяем уникальность slug (исключая текущую запись)
            $existing = $db->fetch(
                'SELECT id FROM themes WHERE slug = :slug AND id != :id',
                [':slug' => $slug, ':id' => $id]
            );
            if ($existing) {
                Response::error('Theme with this slug already exists', 422);
                return;
            }
            $updates[] = 'slug = :slug';
            $params[':slug'] = $slug;
        }

        $description = $request->input('description');
        if ($description !== null) {
            $updates[] = 'description = :description';
            $params[':description'] = $description;
        }

        $color = $request->input('color');
        if ($color !== null) {
            $color = trim((string) $color);
            if (preg_match('/^#[0-9A-Fa-f]{6}$/', $color)) {
                $updates[] = 'color = :color';
                $params[':color'] = $color;
            }
        }

        $icon = $request->input('icon');
        if ($icon !== null) {
            $updates[] = 'icon = :icon';
            $params[':icon'] = $icon;
        }

        $sortOrder = $request->input('sort_order');
        if ($sortOrder !== null) {
            $updates[] = 'sort_order = :sort_order';
            $params[':sort_order'] = (int) $sortOrder;
        }

        $isActive = $request->input('is_active');
        if ($isActive !== null) {
            $updates[] = 'is_active = :is_active';
            $params[':is_active'] = (int) $isActive;
        }

        if (empty($updates)) {
            Response::error('No fields to update', 400);
            return;
        }

        $sql = 'UPDATE themes SET ' . implode(', ', $updates) . ' WHERE id = :id';
        $db->execute($sql, $params);

        $updated = $db->fetch('SELECT * FROM themes WHERE id = :id', [':id' => $id]);

        Response::success($updated);
    }

    /**
     * DELETE /api/v1/themes/{id}
     * Удалить тематику.
     */
    public function destroy(Request $request, int $id): void
    {
        $db = Database::getInstance();

        $theme = $db->fetch('SELECT id FROM themes WHERE id = :id', [':id' => $id]);
        if (!$theme) {
            Response::notFound('Theme not found');
            return;
        }

        $db->execute('DELETE FROM themes WHERE id = :id', [':id' => $id]);

        Response::noContent();
    }

    /**
     * Генерация slug из названия.
     */
    private function generateSlug(string $name): string
    {
        // Транслитерация кириллицы в латиницу
        $translitMap = [
            'а' => 'a', 'б' => 'b', 'в' => 'v', 'г' => 'g', 'д' => 'd',
            'е' => 'e', 'ё' => 'yo', 'ж' => 'zh', 'з' => 'z', 'и' => 'i',
            'й' => 'y', 'к' => 'k', 'л' => 'l', 'м' => 'm', 'н' => 'n',
            'о' => 'o', 'п' => 'p', 'р' => 'r', 'с' => 's', 'т' => 't',
            'у' => 'u', 'ф' => 'f', 'х' => 'h', 'ц' => 'ts', 'ч' => 'ch',
            'ш' => 'sh', 'щ' => 'sch', 'ъ' => '', 'ы' => 'y', 'ь' => '',
            'э' => 'e', 'ю' => 'yu', 'я' => 'ya',
        ];

        $slug = mb_strtolower($name);
        $slug = strtr($slug, $translitMap);
        $slug = preg_replace('/[^a-z0-9\s-]/u', '', $slug);
        $slug = preg_replace('/[\s-]+/', '-', $slug);
        $slug = trim($slug, '-');

        if (empty($slug)) {
            $slug = 'theme-' . time();
        }

        return $slug;
    }
}
