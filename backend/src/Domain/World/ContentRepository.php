<?php

declare(strict_types=1);

namespace Arcantis\Domain\World;

/**
 * Lädt die versionierten Spielinhalte aus content/ (Karten, NPCs, Dialoge, Tutorial, Entdeckungen).
 * Inhalte sind serverseitig vertrauenswürdige Daten; Schlüssel aus Requests werden
 * nur gegen bereits geladene Einträge nachgeschlagen, nie als Dateipfad verwendet.
 */
final class ContentRepository
{
    /** @var array<string, MapGrid> */
    private array $maps = [];
    /** @var array<string, array<string, mixed>>|null */
    private ?array $npcs = null;
    /** @var array<string, array<string, mixed>> */
    private array $dialogues = [];
    /** @var array<string, mixed>|null */
    private ?array $tutorial = null;
    /** @var array<string, array{key: string, map: string, x: float, y: float, range: float, kind: string, title: string, text: string}>|null */
    private ?array $discoveries = null;

    public const DISCOVERY_KINDS = ['book', 'inscription', 'crystal', 'viewpoint', 'secret'];

    public function __construct(private readonly string $root = ARCANTIS_ROOT . '/content')
    {
    }

    /** @return list<string> */
    public function mapKeys(): array
    {
        $keys = [];
        foreach (glob($this->root . '/maps/*.json') ?: [] as $file) {
            $keys[] = basename($file, '.json');
        }
        sort($keys);
        return $keys;
    }

    public function map(string $key): ?MapGrid
    {
        if (isset($this->maps[$key])) {
            return $this->maps[$key];
        }
        if (!in_array($key, $this->mapKeys(), true)) {
            return null;
        }
        $grid = MapGrid::fromTiled($this->json('/maps/' . $key . '.json'));
        if ($grid->key !== $key) {
            throw new \UnexpectedValueException('Kartenschlüssel passt nicht zum Dateinamen: ' . $key);
        }
        return $this->maps[$key] = $grid;
    }

    /** @return array<string, array<string, mixed>> */
    public function npcs(): array
    {
        if ($this->npcs === null) {
            $this->npcs = [];
            foreach ((array) ($this->json('/npcs.json')['npcs'] ?? []) as $npc) {
                $this->npcs[(string) $npc['key']] = $npc;
            }
        }
        return $this->npcs;
    }

    /** @return array<string, mixed>|null */
    public function npc(string $key): ?array
    {
        return $this->npcs()[$key] ?? null;
    }

    /** @return array<string, mixed>|null */
    public function dialogue(string $npcKey): ?array
    {
        if ($this->npc($npcKey) === null) {
            return null;
        }
        if (!isset($this->dialogues[$npcKey])) {
            $file = '/dialogues/' . $npcKey . '.json';
            if (!is_file($this->root . $file)) {
                return null;
            }
            $this->dialogues[$npcKey] = $this->json($file);
        }
        return $this->dialogues[$npcKey];
    }

    /** @return array<string, mixed> */
    public function tutorial(): array
    {
        return $this->tutorial ??= $this->json('/tutorial.json');
    }

    /**
     * Entdeckungen aus content/discoveries.json, nach Schlüssel. Ungültige Einträge sind ein Inhaltsfehler (Ausnahme),
     * kein stilles Überspringen – sonst würde ein Tippfehler eine Entdeckung unauffindbar machen.
     * @return array<string, array{key: string, map: string, x: float, y: float, range: float, kind: string, title: string, text: string}>
     */
    public function discoveries(): array
    {
        if ($this->discoveries === null) {
            $this->discoveries = [];
            foreach ($this->json('/discoveries.json') as $d) {
                if (!is_array($d) || !is_string($d['key'] ?? null) || preg_match('/^[a-z0-9_]{1,53}$/', $d['key']) !== 1
                    || !is_string($d['map'] ?? null) || !is_numeric($d['x'] ?? null) || !is_numeric($d['y'] ?? null)
                    || !is_numeric($d['range'] ?? null) || !in_array($d['kind'] ?? null, self::DISCOVERY_KINDS, true)
                    || !is_string($d['title'] ?? null) || !is_string($d['text'] ?? null) || isset($this->discoveries[$d['key']])) {
                    throw new \UnexpectedValueException('Ungültige Entdeckung in content/discoveries.json: ' . json_encode($d));
                }
                $this->discoveries[$d['key']] = [
                    'key' => $d['key'], 'map' => $d['map'], 'x' => (float) $d['x'], 'y' => (float) $d['y'], 'range' => (float) $d['range'],
                    'kind' => (string) $d['kind'], 'title' => $d['title'], 'text' => $d['text'],
                ];
            }
        }
        return $this->discoveries;
    }

    /** @return array{key: string, map: string, x: float, y: float, range: float, kind: string, title: string, text: string}|null */
    public function discovery(string $key): ?array
    {
        return $this->discoveries()[$key] ?? null;
    }

    /** @return array<string, mixed> */
    private function json(string $relative): array
    {
        $data = json_decode((string) file_get_contents($this->root . $relative), true, 64, JSON_THROW_ON_ERROR);
        return is_array($data) ? $data : [];
    }
}
