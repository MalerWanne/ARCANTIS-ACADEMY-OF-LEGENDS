<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat;

use Arcantis\Domain\Combat\Engine\BattleState;

/**
 * Kampfstatistik für Sieg- und Niederlagenbildschirm (Spec 9.4, M3-C Task 25): reine Auswertung der gespeicherten
 * Ereignisse (combat_events) aus Sicht eines Teilnehmers. Der Client zeigt diese Zahlen nur an.
 *
 *  - rounds:       Runde, in der der Kampf endete (BattleState::round)
 *  - damageDealt:  LP-Verlust gegnerischer Figuren durch `damage`/schadende `status_tick` mit source = Betrachter
 *  - damageTaken:  LP-Verlust des Betrachters (`damage`/schadende `status_tick`, beliebige Quelle)
 *  - healing:      tatsächlich geheilte LP (`heal` und heilende `status_tick` – Regeneration, Statusart `hot`) mit
 *                  source = Betrachter
 *  - crits:        `crit` mit actor = Betrachter
 *  - reactions:    `reaction`, an der der Betrachter beteiligt war (contributors)
 *
 * @phpstan-type Summary array{rounds: int, damageDealt: int, damageTaken: int, healing: int, crits: int, reactions: int}
 */
final class CombatSummary
{
    /**
     * @param list<array{seq: int, round: int, type: string, payload: array<string, mixed>}> $events
     * @return Summary
     */
    public static function of(array $events, BattleState $state, int $viewerSlot): array
    {
        $myTeam = $state->participants[$viewerSlot]->team ?? 'player';
        $team = [];
        foreach ($state->participants as $p) {
            $team[$p->slot] = $p->team;
        }
        $out = ['rounds' => $state->round, 'damageDealt' => 0, 'damageTaken' => 0, 'healing' => 0, 'crits' => 0, 'reactions' => 0];
        foreach ($events as $e) {
            $p = $e['payload'];
            $amount = is_int($p['amount'] ?? null) ? max(0, $p['amount']) : 0;
            $source = is_int($p['source'] ?? null) ? $p['source'] : null;
            $target = is_int($p['target'] ?? null) ? $p['target'] : null;
            $type = $e['type'];
            if ($type === 'status_tick') {
                // Ein Statusticken heilt (hot, EffectEngine::applyHeal) oder schadet (dot, applyDamage); Ticks ohne
                // LP-Wirkung (skip_action, modify_duration) tragen keinen Betrag und zählen damit ohnehin nicht.
                $type = self::isHealTick($p, $state) ? 'heal' : 'damage';
            }
            switch ($type) {
                case 'damage':
                    if ($target === $viewerSlot) {
                        $out['damageTaken'] += $amount;
                    } elseif ($source === $viewerSlot && $target !== null && ($team[$target] ?? $myTeam) !== $myTeam) {
                        $out['damageDealt'] += $amount;
                    }
                    break;
                case 'heal':
                    if ($source === $viewerSlot) {
                        $out['healing'] += $amount;
                    }
                    break;
                case 'crit':
                    if (($p['actor'] ?? null) === $viewerSlot) {
                        $out['crits']++;
                    }
                    break;
                case 'reaction':
                    if (is_array($p['contributors'] ?? null) && in_array($viewerSlot, $p['contributors'], true)) {
                        $out['reactions']++;
                    }
                    break;
            }
        }
        return $out;
    }

    /**
     * Heilendes Statusticken? Maßgeblich ist die Statusart im eingefrorenen Snapshot (`rule.kind` = `hot`). Fehlt der
     * Status dort, entscheidet die Form: Schadensereignisse tragen immer `school` (auch null), Heilereignisse nie.
     * @param array<string, mixed> $payload
     */
    private static function isHealTick(array $payload, BattleState $state): bool
    {
        $key = $payload['key'] ?? null;
        $statuses = $state->snapshot['statuses'] ?? null;
        $def = is_string($key) && is_array($statuses) ? ($statuses[$key] ?? null) : null;
        if (is_array($def) && is_array($def['rule'] ?? null) && is_string($def['rule']['kind'] ?? null)) {
            return $def['rule']['kind'] === 'hot';
        }
        return !array_key_exists('school', $payload);
    }
}
