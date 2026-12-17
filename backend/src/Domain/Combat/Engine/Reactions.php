<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

/**
 * Elementarreaktionen (Definitionen nur aus BattleState::snapshot['reactions'], content/reactions.json).
 *
 * Ein Zauber der Schule X trifft ein Ziel mit einem Status der Partnerschule Y (`statusSchools[Y]`) → genau eine
 * Reaktion; X muss das Paarmitglied ohne Statusliste sein (Wildfeuer: Nature auf Verbrennung, nicht Inferno).
 * Der auslösende Status wird ohne eigene Wirkung verbraucht (Zeitrunen ohne Ablaufschaden); war er ein dauerhafter
 * Startstatus des Gegners, kehrt der Marker erst nach einer Abklingzeit zurück (StatusEngine::markerConsumed). Wirkung datengetrieben
 * aus `values`, in der Reihenfolge der Beschreibungen: Stärkungen entfernen (purgeBuffs) → Schaden ohne Schule
 * (nur Schadensreduktion und Schild greifen) → Lebensraub (healPct) → Ausbreitung (spread, Tiefe 1) →
 * Betäubung mit Seed-Chance (stun, Tiefe 1) → Dauerverschiebung (debuffDelta/buffDelta).
 * Reaktionen lösen keine Reaktionen aus: innerhalb einer Reaktion ist check() wirkungslos.
 */
final class Reactions
{
    private static bool $active = false;

    /**
     * @param list<string>|null $eligibleKeys Status, die das Ziel schon vor dem auslösenden Zauber trug (null = alle);
     *                                       verhindert, dass ein Zauber eine Verbrennung verbraucht, die er selbst verteilt hat
     */
    public static function check(
        BattleState $s,
        int $attackerSlot,
        string $spellSchool,
        int $targetSlot,
        Rng $rng,
        EventLog $log,
        ?array $eligibleKeys = null,
    ): void {
        if (self::$active) {
            return;
        }
        $target = StatusEngine::participant($s, $targetSlot);
        if ($target->defeated) {
            return;
        }
        $reactions = $s->snapshot['reactions'] ?? null;
        if (!is_array($reactions)) {
            throw new CorruptStateException('reactions fehlt im Snapshot');
        }
        foreach ($reactions as $r) {
            if (!is_array($r) || !is_array($r['pair'] ?? null) || !is_array($r['statusSchools'] ?? null)) {
                throw new CorruptStateException('Reaktion ungültig');
            }
            if (!in_array($spellSchool, $r['pair'], true) || array_key_exists($spellSchool, $r['statusSchools'])) {
                continue;
            }
            foreach ($r['statusSchools'] as $keys) {
                foreach (is_array($keys) ? $keys : [] as $key) {
                    if (!is_string($key) || !StatusEngine::has($target, $key)
                        || ($eligibleKeys !== null && !in_array($key, $eligibleKeys, true))) {
                        continue;
                    }
                    self::$active = true;
                    try {
                        self::resolve($s, $r, $key, $attackerSlot, $targetSlot, $rng, $log);
                    } finally {
                        self::$active = false;
                    }
                    return;
                }
            }
        }
    }

    /** @param array<mixed> $r */
    private static function resolve(BattleState $s, array $r, string $statusKey, int $attackerSlot, int $targetSlot, Rng $rng, EventLog $log): void
    {
        $consumed = StatusEngine::consume($s, $targetSlot, $statusKey);
        StatusEngine::markerConsumed($s, $targetSlot, $statusKey);
        $stacks = $consumed['stacks'] ?? 1;
        $values = is_array($r['values'] ?? null) ? $r['values'] : [];
        $int = static fn (array $a, string $k): int => is_int($a[$k] ?? null) ? $a[$k] : 0;
        $log->push('reaction', [
            'key' => $r['key'] ?? '', 'pair' => $r['pair'], 'contributors' => [$attackerSlot],
            'target' => $targetSlot, 'consumed' => $statusKey,
        ]);

        if ($int($values, 'purgeBuffs') > 0) {
            StatusEngine::remove($s, $targetSlot, 'buff', $int($values, 'purgeBuffs'), 'reaction', $log);
        }
        $school = is_string($values['damageSchool'] ?? null) ? $values['damageSchool'] : null;
        $base = $int($values, 'damage');
        $dealt = $base > 0
            ? EffectEngine::applyDamage($s, $attackerSlot, $targetSlot, EffectEngine::schoolDamage($s, $attackerSlot, $targetSlot, $base, $school), $school, $log, 'damage', ['reaction' => $r['key'] ?? ''])
            : 0;
        if ($int($values, 'healPct') > 0 && $dealt > 0) {
            EffectEngine::applyHeal($s, $attackerSlot, $attackerSlot, intdiv($dealt * $int($values, 'healPct'), 100), $log);
        }
        $spread = $values['spread'] ?? null;
        if (is_array($spread) && is_string($spread['status'] ?? null)) {
            $attacker = StatusEngine::participant($s, $attackerSlot);
            foreach (EffectEngine::livingOpponents($s, $attacker) as $slot) {
                StatusEngine::apply(
                    $s, $slot, $spread['status'], $int($spread, 'duration'),
                    ($spread['keepStacks'] ?? false) === true ? $stacks : 1,
                    $attackerSlot, $log, 1, $int($spread, 'value'),
                );
            }
        }
        $stun = $values['stun'] ?? null;
        if (is_array($stun) && $rng->chance($int($stun, 'chance'))) {
            StatusEngine::apply($s, $targetSlot, 'stun', max(1, $int($stun, 'duration')), 1, $attackerSlot, $log, 1);
        }
        if ($int($values, 'debuffDelta') !== 0) {
            StatusEngine::modifyDuration($s, $targetSlot, 'debuff', $int($values, 'debuffDelta'), $log);
        }
        if ($int($values, 'buffDelta') !== 0) {
            StatusEngine::modifyDuration($s, $targetSlot, 'buff', $int($values, 'buffDelta'), $log);
        }
    }
}
