<?php

declare(strict_types=1);

namespace Arcantis\Domain\World;

/**
 * Serverseitige Sicht auf eine Tiled-Karte (isometrisch, Kachelkoordinaten):
 * begehbares Raster, Portale, Startpunkte sowie Kampfzonen und Gegner-Startpunkte (Vorbereitung M3). Positionen sind Kachel-Fließkommazahlen,
 * die Kachelmitte liegt bei .5. Objektkoordinaten in Tiled-Iso-JSON sind Kachel × Kachelhöhe (32).
 */
final class MapGrid
{
    public const DIRS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];

    /**
     * @param array<int, array<int, bool>> $walkable [y][x]
     * @param array<string, array{x: float, y: float, w: float, h: float, target: string, targetSpawn: string, label: string, requiresFlag: ?string, lockedText: ?string}> $portals
     * @param array<string, array{x: float, y: float, dir: string}> $spawns
     * @param array<string, array{x: float, y: float, w: float, h: float, minLevel: int, enemyGroup: string}> $combatZones
     *   Kampfzonen (Tiled-Rechteck combat_zone) nach zoneKey
     * @param array<string, array{x: float, y: float, enemyKey: string, zoneKey: string}> $enemySpawns
     *   Gegner-Startpunkte (Tiled-Punkt enemy_spawn) nach Objektname
     */
    public function __construct(
        public readonly string $key,
        public readonly string $name,
        public readonly int $width,
        public readonly int $height,
        private readonly array $walkable,
        public readonly array $portals,
        public readonly array $spawns,
        public readonly array $combatZones = [],
        public readonly array $enemySpawns = [],
    ) {
    }

    /** @param array<string, mixed> $json */
    public static function fromTiled(array $json): self
    {
        $props = self::props($json['properties'] ?? []);
        $width = (int) ($json['width'] ?? 0);
        $height = (int) ($json['height'] ?? 0);
        $unit = (float) ($json['tileheight'] ?? 32);
        if ($width < 1 || $height < 1 || $width > 256 || $height > 256 || ($json['orientation'] ?? '') !== 'isometric') {
            throw new \UnexpectedValueException('Ungültige Karte');
        }

        // Kachel-GID → begehbar (aus den Tileset-Eigenschaften).
        $walkableGid = [0 => true];
        $blockingGid = [];
        foreach ((array) ($json['tilesets'] ?? []) as $tileset) {
            $first = (int) ($tileset['firstgid'] ?? 1);
            foreach ((array) ($tileset['tiles'] ?? []) as $tile) {
                $tp = self::props($tile['properties'] ?? []);
                $gid = $first + (int) $tile['id'];
                $walkableGid[$gid] = ($tp['walkable'] ?? false) === true;
                $blockingGid[$gid] = ($tp['walkable'] ?? false) !== true;
            }
        }

        $grid = array_fill(0, $height, array_fill(0, $width, false));
        $portals = [];
        $spawns = [];
        $zones = [];
        $enemies = [];
        foreach ((array) ($json['layers'] ?? []) as $layer) {
            $type = $layer['type'] ?? '';
            if ($type === 'tilelayer') {
                $data = array_values((array) ($layer['data'] ?? []));
                if (count($data) !== $width * $height) {
                    throw new \UnexpectedValueException('Ebene passt nicht zur Kartengröße');
                }
                $isGround = ($layer['name'] ?? '') === 'ground';
                foreach ($data as $i => $gid) {
                    $gid = (int) $gid;
                    $x = $i % $width;
                    $y = intdiv($i, $width);
                    if ($isGround) {
                        $grid[$y][$x] = $gid !== 0 && ($walkableGid[$gid] ?? false);
                    } elseif ($gid !== 0 && ($blockingGid[$gid] ?? true)) {
                        $grid[$y][$x] = false;
                    }
                }
            } elseif ($type === 'objectgroup') {
                foreach ((array) ($layer['objects'] ?? []) as $obj) {
                    $op = self::props($obj['properties'] ?? []);
                    $name = (string) ($obj['name'] ?? '');
                    $ox = (float) $obj['x'] / $unit;
                    $oy = (float) $obj['y'] / $unit;
                    if (($obj['type'] ?? '') === 'spawn') {
                        $dir = (string) ($op['dir'] ?? 's');
                        $spawns[$name] = ['x' => $ox, 'y' => $oy, 'dir' => in_array($dir, self::DIRS, true) ? $dir : 's'];
                    } elseif (($obj['type'] ?? '') === 'portal') {
                        $portals[$name] = [
                            'x' => $ox, 'y' => $oy,
                            'w' => (float) $obj['width'] / $unit, 'h' => (float) $obj['height'] / $unit,
                            'target' => (string) ($op['target'] ?? ''),
                            'targetSpawn' => (string) ($op['targetSpawn'] ?? ''),
                            'label' => (string) ($op['label'] ?? ''),
                            'requiresFlag' => isset($op['requiresFlag']) ? (string) $op['requiresFlag'] : null,
                            'lockedText' => isset($op['lockedText']) ? (string) $op['lockedText'] : null,
                        ];
                    } elseif (($obj['type'] ?? '') === 'combat_zone') {
                        $zoneKey = (string) ($op['zoneKey'] ?? '');
                        if ($zoneKey === '' || isset($zones[$zoneKey])) {
                            throw new \UnexpectedValueException('Kampfzone ohne oder mit doppeltem zoneKey');
                        }
                        $zones[$zoneKey] = [
                            'x' => $ox, 'y' => $oy,
                            'w' => (float) $obj['width'] / $unit, 'h' => (float) $obj['height'] / $unit,
                            'minLevel' => max(1, (int) ($op['minLevel'] ?? 1)),
                            'enemyGroup' => (string) ($op['enemyGroup'] ?? ''),
                        ];
                    } elseif (($obj['type'] ?? '') === 'enemy_spawn') {
                        $enemies[$name] = [
                            'x' => $ox, 'y' => $oy,
                            'enemyKey' => (string) ($op['enemyKey'] ?? ''),
                            'zoneKey' => (string) ($op['zoneKey'] ?? ''),
                        ];
                    }
                }
            }
        }

        return new self((string) ($props['key'] ?? ''), (string) ($props['name'] ?? ''), $width, $height, $grid, $portals, $spawns, $zones, $enemies);
    }

    /**
     * @param mixed $list
     * @return array<string, mixed>
     */
    private static function props(mixed $list): array
    {
        $out = [];
        foreach (is_array($list) ? $list : [] as $p) {
            if (is_array($p) && isset($p['name'])) {
                $out[(string) $p['name']] = $p['value'] ?? null;
            }
        }
        return $out;
    }

    public function isWalkable(float $x, float $y): bool
    {
        if (!is_finite($x) || !is_finite($y) || $x < 0 || $y < 0 || $x >= $this->width || $y >= $this->height) {
            return false;
        }
        return $this->walkable[(int) floor($y)][(int) floor($x)];
    }

    /** Prüft eine Strecke in Schritten von höchstens 0,25 Kacheln auf Wände (keine Ecken-Abkürzung durch Wände). */
    public function segmentClear(float $ax, float $ay, float $bx, float $by): bool
    {
        $dist = hypot($bx - $ax, $by - $ay);
        $steps = max(1, (int) ceil($dist / 0.25));
        for ($i = 1; $i <= $steps; $i++) {
            $t = $i / $steps;
            if (!$this->isWalkable($ax + ($bx - $ax) * $t, $ay + ($by - $ay) * $t)) {
                return false;
            }
        }
        return true;
    }

    /** Abstand eines Punktes zum Portalrechteck (0 = innerhalb). */
    public function distanceToPortal(string $portal, float $x, float $y): float
    {
        $p = $this->portals[$portal];
        $dx = max($p['x'] - $x, 0.0, $x - ($p['x'] + $p['w']));
        $dy = max($p['y'] - $y, 0.0, $y - ($p['y'] + $p['h']));
        return hypot($dx, $dy);
    }
}
