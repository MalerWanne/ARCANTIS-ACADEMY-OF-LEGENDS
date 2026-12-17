<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat;

use Arcantis\Domain\World\MapGrid;
use Arcantis\Kernel\HttpException;

/**
 * Serverseitige Zonenprüfung beim Herausfordern eines Gegners (M3-A, Spec 6.3). Reine Funktion ohne Datenbank:
 * Der Aufrufer (CombatGate) liefert Charakter, gesperrte Position, Flags, Karte des Spawns und die gespeicherte
 * Abklingzeit. Ob die Figur idle ist, prüft CombatGate unter der Kampfsperre.
 *
 * Reihenfolge und Codes:
 *  1. unbekannter/leerer/überlanger Schlüssel, fremde Karte im Schlüssel, Spawn ohne Zone → 404 unknown_spawn
 *  2. Figur steht auf einer anderen Karte                                              → 409 wrong_map
 *  3. Abstand Figur ↔ Spawnpunkt > 2,2 Kacheln (inklusive; Client 1,9)                  → 409 too_far
 *  4. Stufe < minLevel der Zone                                                        → 403 level_too_low
 *  5. requiresFlag der Zone ODER des Spawns fehlt (beide optional)                    → 403 locked
 *  6. Abklingzeit läuft noch                                                           → 409 cooldown {retryAfter}
 */
final class ChallengeRules
{
    /** Herausforderungsreichweite mit Servertoleranz (Client: 1,9 Kacheln wie Sprechen). */
    public const RANGE = 2.2;
    /** Gleitkomma-Spielraum, damit genau 2,2 Kacheln nicht an Rundung scheitern (2,21 bleibt zu weit). */
    private const EPSILON = 1e-9;

    /**
     * @param array{level: int} $char
     * @param array{map: string, x: float, y: float} $pos
     * @param list<string> $flags
     * @return array{
     *   spawn: array{key: string, name: string, x: float, y: float, enemyKey: string, zoneKey: string, requiresFlag: ?string, cooldownSeconds: int},
     *   zone: array{key: string, x: float, y: float, w: float, h: float, minLevel: int, enemyGroup: string, requiresFlag: ?string}
     * }
     */
    public static function check(array $char, array $pos, array $flags, MapGrid $map, string $spawnKey, ?\DateTimeImmutable $cooldownUntil, \DateTimeImmutable $now): array
    {
        $spawn = $map->enemySpawn($spawnKey);
        $zone = $spawn !== null ? ($map->combatZones[$spawn['zoneKey']] ?? null) : null;
        if ($spawn === null || $zone === null) {
            throw new HttpException(404, 'unknown_spawn', 'Diesen Gegner gibt es hier nicht.');
        }
        if ($pos['map'] !== $map->key) {
            throw HttpException::conflict('wrong_map', 'Du befindest dich auf einer anderen Karte.');
        }
        if (hypot($spawn['x'] - $pos['x'], $spawn['y'] - $pos['y']) > self::RANGE + self::EPSILON) {
            throw HttpException::conflict('too_far', 'Du bist zu weit entfernt. Geh näher heran.');
        }
        if ($char['level'] < $zone['minLevel']) {
            throw new HttpException(403, 'level_too_low', sprintf('Dafür brauchst du mindestens Stufe %d.', $zone['minLevel']), ['minLevel' => $zone['minLevel']]);
        }
        foreach ([$zone['requiresFlag'], $spawn['requiresFlag']] as $required) {
            if ($required !== null && !in_array($required, $flags, true)) {
                throw new HttpException(403, 'locked', 'Diese Herausforderung ist noch nicht freigeschaltet.');
            }
        }
        if ($cooldownUntil !== null && $cooldownUntil > $now) {
            $wait = (float) $cooldownUntil->format('U.u') - (float) $now->format('U.u');
            $retryAfter = max(1, (int) ceil($wait - self::EPSILON));
            throw new HttpException(409, 'cooldown', sprintf('Dieser Gegner sammelt noch Kraft. Versuche es in %d s erneut.', $retryAfter), ['retryAfter' => $retryAfter]);
        }
        return ['spawn' => $spawn, 'zone' => ['key' => $spawn['zoneKey']] + $zone];
    }
}
