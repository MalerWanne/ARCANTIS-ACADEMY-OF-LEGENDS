<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

/**
 * Bossmechanik „The Forgotten Guardian“ (Spec 9.2, 14.6). Daten nur aus `snapshot.enemies[<boss>].boss`, Zustand in
 * `BattleState::boss`:
 * `{slot, enemyKey, phase, transitioned: list<int>, shieldSchool: string|null, crystals: list<int>, judgementRound: int|null}`.
 *
 * - Phase 1 „Versiegelt“: zu jedem Rundenbeginn wählt der Seed die Schildschule aus `runeShield.rotation`, nie dieselbe
 *   wie in der Vorrunde (Ereignis `announce` {mechanic: rune_shield}). Schaden genau dieser Schule wird zu `absorbPct`
 *   (75 %, abgerundet) absorbiert – nie alles, mindestens 1 Punkt kommt durch. Schaden ohne Schule (Verbrennung, Gift,
 *   Fluch) zählt voll.
 * - Schwellen: `phases[].toPct` der aktuellen Phase (70 %, 35 %; LP-Schwelle = hpMax × pct / 100, abgerundet). Schaden
 *   endet an der Schwelle, der Überschuss verfällt (hpFloor). Der Übergang selbst passiert nach der auslösenden Aktion
 *   bzw. dem Statusschritt (check), genau einmal je Phase (`transitioned`), nur dabei +`transitionEssence` Essenz für den
 *   Boss (dokumentierte Ausnahme von den Ressourcenregeln, Spec 7.8). Mehrere Schwellen in einem Treffer sind unmöglich.
 * - Phase 2 „Erwacht“: beschwört `summon.count` × `summon.enemy` (Arkane Kristalle) als eigene Teilnehmer in den nächsten
 *   freien Slots (Ereignis `summon`). Solange einer steht: Wächter +`damageDealtPct` % Zauberschaden und zum Rundenende
 *   +`regeneration` LP. Fällt der Wächter, zerfallen seine Kristalle.
 * - Phase 3 „Zorn des Archivs“: „Urteil der Ewigkeit“ alle `everyRounds` Runden ab dem Übergang; `announceRoundsBefore`
 *   Runden vorher zum Rundenbeginn angekündigt (`announce` mit `inRounds`). In der Schlagrunde ersetzt das Urteil die
 *   Aktion des Wächters (ohne Karte, ohne Kosten; Ruling 16). Betäubung lässt den Schlag entfallen, der Takt läuft weiter.
 */
final class BossRules
{
    /** Legt den Bosszustand an, wenn ein Gegner Bossdaten hat (beim Kampfstart). */
    public static function init(BattleState $s): void
    {
        foreach ($s->participants as $slot => $p) {
            if ($p->enemyKey !== null && is_array(StatusEngine::enemyDef($s, $p->enemyKey)['boss'] ?? null)) {
                $s->boss = [
                    'slot' => $slot, 'enemyKey' => $p->enemyKey, 'phase' => 1, 'transitioned' => [],
                    'shieldSchool' => null, 'crystals' => [], 'judgementRound' => null,
                ];
                return;
            }
        }
    }

    /** Rundenbeginn: Schildschule wählen (Phase 1), Urteil ankündigen (Phase 3). */
    public static function roundStart(BattleState $s, Rng $rng, EventLog $log): void
    {
        $boss = self::bossParticipant($s);
        if ($boss === null || $boss->defeated) {
            return;
        }
        $def = self::def($s);
        $shield = self::arr($def, 'runeShield');
        if (self::phase($s) === self::int($shield, 'phase')) {
            $rotation = array_values(array_filter(self::arr($shield, 'rotation'), 'is_string'));
            $previous = $s->boss['shieldSchool'] ?? null;
            $choices = array_values(array_filter($rotation, static fn (string $x): bool => $x !== $previous));
            if ($choices === []) {
                throw new CorruptStateException('Runenschild ohne Schulen');
            }
            $school = $choices[$rng->int(0, count($choices) - 1)];
            self::set($s, 'shieldSchool', $school);
            $log->push('announce', ['actor' => $boss->slot, 'mechanic' => 'rune_shield', 'school' => $school, 'round' => $s->round]);
        }
        $j = self::arr($def, 'judgement');
        $due = $s->boss['judgementRound'] ?? null;
        if (is_int($due) && self::phase($s) === self::int($j, 'phase') && $due - self::int($j, 'announceRoundsBefore') === $s->round) {
            $log->push('announce', [
                'actor' => $boss->slot, 'spell' => self::str($j, 'ability'), 'round' => $due, 'inRounds' => $due - $s->round,
            ]);
        }
    }

    /**
     * Runenschild (Phase 1): absorbiert absorbPct % (abgerundet) des Schadens der Schildschule. Ereignis `absorb`.
     * @return int verbleibender Schaden
     */
    public static function runeShield(BattleState $s, int $targetSlot, int $amount, ?string $school, EventLog $log): int
    {
        if ($s->boss === null || ($s->boss['slot'] ?? null) !== $targetSlot || $school === null || $amount <= 0) {
            return $amount;
        }
        $shield = self::arr(self::def($s), 'runeShield');
        if (self::phase($s) !== self::int($shield, 'phase') || ($s->boss['shieldSchool'] ?? null) !== $school) {
            return $amount;
        }
        $absorbed = intdiv($amount * min(99, max(0, self::int($shield, 'absorbPct'))), 100);
        if ($absorbed > 0) {
            $log->push('absorb', ['target' => $targetSlot, 'key' => 'rune_shield', 'amount' => $absorbed, 'remaining' => null, 'school' => $school]);
        }
        return $amount - $absorbed;
    }

    /** Untergrenze der LP in diesem Treffer: Schwelle der aktuellen Phase, solange ihr Übergang aussteht; sonst 0. */
    public static function hpFloor(BattleState $s, int $slot): int
    {
        if ($s->boss === null || ($s->boss['slot'] ?? null) !== $slot) {
            return 0;
        }
        $phase = self::phase($s);
        if (in_array($phase + 1, self::transitioned($s), true)) {
            return 0;
        }
        $pct = self::int(self::phaseDef($s, $phase), 'toPct');
        return $pct <= 0 ? 0 : intdiv($s->participants[$slot]->hpMax * $pct, 100);
    }

    /** Zusätzlicher Zauberschaden in % für $slot (Wächter, solange ein beschworener Kristall steht). */
    public static function damageDealtPct(BattleState $s, int $slot): int
    {
        if ($s->boss === null || ($s->boss['slot'] ?? null) !== $slot || !self::crystalStanding($s)) {
            return 0;
        }
        return self::int(self::arr(self::arr(self::def($s), 'summon'), 'whileAlive'), 'damageDealtPct');
    }

    /**
     * Nach jeder Aktion und jedem Statusschritt: Phasenübergang, wenn die Schwelle erreicht ist (genau einmal);
     * fällt der Wächter, zerfallen seine Kristalle.
     */
    public static function check(BattleState $s, Rng $rng, EventLog $log): void
    {
        $boss = self::bossParticipant($s);
        if ($boss === null) {
            return;
        }
        if ($boss->defeated) {
            foreach (self::crystals($s) as $slot) {
                $c = $s->participants[$slot];
                if (!$c->defeated) {
                    $c->hp = 0;
                    $c->defeated = true;
                    $c->statuses = [];
                    $log->push('defeat', ['slot' => $slot, 'by' => null, 'reason' => 'bound']);
                }
            }
            return;
        }
        $phase = self::phase($s);
        $next = $phase + 1;
        if (in_array($next, self::transitioned($s), true) || !self::hasPhase($s, $next)) {
            return;
        }
        $pct = self::int(self::phaseDef($s, $phase), 'toPct');
        if ($boss->hp > intdiv($boss->hpMax * $pct, 100)) {
            return;
        }
        $def = self::def($s);
        $to = self::phaseDef($s, $next);
        self::set($s, 'phase', $next);
        self::set($s, 'transitioned', [...self::transitioned($s), $next]);
        if ($next > self::int(self::arr($def, 'runeShield'), 'phase')) {
            self::set($s, 'shieldSchool', null);
        }
        $log->push('phase_change', [
            'slot' => $boss->slot, 'from' => $phase, 'to' => $next, 'key' => self::str($to, 'key'), 'name' => self::str($to, 'name'),
        ]);
        $memo = $s->ai[$boss->slot] ?? null;
        if (is_array($memo) && is_string($memo['spell'] ?? null) && is_int($memo['round'] ?? null) && $memo['round'] >= $s->round) {
            // ein bereits angekündigter Schlag des Bosses verfällt mit dem Phasenwechsel
            unset($s->ai[$boss->slot]);
            $log->push('announce_cancel', ['source' => $boss->slot, 'spell' => $memo['spell'], 'reason' => 'phase_change']);
        }
        $max = self::essenceMax($s);
        $gain = min($max, $boss->essence + self::int($def, 'transitionEssence')) - $boss->essence;
        $boss->essence += $gain;
        $log->push('essence_gain', ['slot' => $boss->slot, 'amount' => $gain, 'essence' => $boss->essence, 'reason' => 'phase_change']);
        $summon = self::arr($def, 'summon');
        if ($next === self::int($summon, 'phase')) {
            for ($i = 0, $n = self::int($summon, 'count'); $i < $n; $i++) {
                self::summon($s, $boss, self::str($summon, 'enemy'), $rng, $log);
            }
        }
        $j = self::arr($def, 'judgement');
        if ($next === self::int($j, 'phase')) {
            self::set($s, 'judgementRound', $s->round + self::int($j, 'everyRounds'));
        }
    }

    /** Rundenende: Regeneration des Wächters, solange ein Kristall steht. */
    public static function roundEnd(BattleState $s, EventLog $log): void
    {
        $boss = self::bossParticipant($s);
        if ($boss === null || $boss->defeated || !self::crystalStanding($s)) {
            return;
        }
        $regen = self::int(self::arr(self::arr(self::def($s), 'summon'), 'whileAlive'), 'regeneration');
        $source = null;
        foreach (self::crystals($s) as $slot) {
            if (!$s->participants[$slot]->defeated) {
                $source = $slot;
                break;
            }
        }
        EffectEngine::applyHeal($s, $source, $boss->slot, $regen, $log, 'heal', ['reason' => 'crystal']);
    }

    /**
     * Ist in dieser Runde das Urteil fällig? Dann liefert die Funktion dessen Zauberschlüssel und stellt den Takt auf den
     * nächsten Schlag (Runde + everyRounds); sonst null. Einmal je Runde bei der Aktionswahl aufrufen.
     */
    public static function takeJudgement(BattleState $s): ?string
    {
        $boss = self::bossParticipant($s);
        $due = $s->boss['judgementRound'] ?? null;
        if ($boss === null || $boss->defeated || !is_int($due) || $due !== $s->round) {
            return null;
        }
        $j = self::arr(self::def($s), 'judgement');
        if (self::phase($s) !== self::int($j, 'phase')) {
            return null;
        }
        self::set($s, 'judgementRound', $due + self::int($j, 'everyRounds'));
        return self::str($j, 'ability');
    }

    public static function isBoss(BattleState $s, int $slot): bool
    {
        return $s->boss !== null && ($s->boss['slot'] ?? null) === $slot;
    }

    // ---------------------------------------------------------------------------------------------

    private static function summon(BattleState $s, Participant $boss, string $enemyKey, Rng $rng, EventLog $log): void
    {
        $e = StatusEngine::enemyDef($s, $enemyKey) ?? throw new CorruptStateException('Beschwörung nicht im Snapshot: ' . $enemyKey);
        $slot = max([-1, ...array_keys($s->participants)]) + 1;
        $p = RoundResolver::enemyParticipant($s, $slot, $enemyKey, $e, 'summon', false, $rng);
        $s->participants[$slot] = $p;
        ksort($s->participants);
        self::set($s, 'crystals', [...self::crystals($s), $slot]);
        $log->push('summon', [
            'actor' => $boss->slot, 'slot' => $slot, 'enemyKey' => $enemyKey, 'name' => $p->name,
            'hp' => $p->hp, 'hpMax' => $p->hpMax, 'team' => $p->team,
        ]);
        EffectEngine::drawCards($s, $slot, RoundResolver::config($s, 'handSize'), $rng, $log);
        StatusEngine::applyStartStatuses($s, $slot, $log);
    }

    private static function crystalStanding(BattleState $s): bool
    {
        foreach (self::crystals($s) as $slot) {
            if (!$s->participants[$slot]->defeated) {
                return true;
            }
        }
        return false;
    }

    /** @return list<int> */
    private static function crystals(BattleState $s): array
    {
        $out = [];
        foreach (is_array($s->boss['crystals'] ?? null) ? $s->boss['crystals'] : [] as $slot) {
            if (!is_int($slot) || !isset($s->participants[$slot])) {
                throw new CorruptStateException('Kristall-Slot ungültig');
            }
            $out[] = $slot;
        }
        return $out;
    }

    /** @return list<int> */
    private static function transitioned(BattleState $s): array
    {
        $t = $s->boss['transitioned'] ?? [];
        return is_array($t) ? array_values(array_filter($t, 'is_int')) : [];
    }

    private static function bossParticipant(BattleState $s): ?Participant
    {
        if ($s->boss === null) {
            return null;
        }
        $slot = $s->boss['slot'] ?? null;
        return is_int($slot) ? ($s->participants[$slot] ?? throw new CorruptStateException('Boss-Slot ungültig')) : null;
    }

    private static function phase(BattleState $s): int
    {
        $phase = $s->boss['phase'] ?? null;
        return is_int($phase) ? $phase : throw new CorruptStateException('Bossphase fehlt');
    }

    /** @return array<string, mixed> Bossdaten aus dem Snapshot */
    private static function def(BattleState $s): array
    {
        $key = $s->boss['enemyKey'] ?? null;
        $boss = is_string($key) ? (StatusEngine::enemyDef($s, $key)['boss'] ?? null) : null;
        if (!is_array($boss)) {
            throw new CorruptStateException('Bossdaten fehlen im Snapshot');
        }
        /** @var array<string, mixed> $boss */
        return $boss;
    }

    private static function hasPhase(BattleState $s, int $phase): bool
    {
        foreach (self::arr(self::def($s), 'phases') as $p) {
            if (is_array($p) && ($p['phase'] ?? null) === $phase) {
                return true;
            }
        }
        return false;
    }

    /** @return array<string, mixed> */
    private static function phaseDef(BattleState $s, int $phase): array
    {
        foreach (self::arr(self::def($s), 'phases') as $p) {
            if (is_array($p) && ($p['phase'] ?? null) === $phase) {
                /** @var array<string, mixed> $p */
                return $p;
            }
        }
        throw new CorruptStateException('Bossphase unbekannt: ' . $phase);
    }

    private static function set(BattleState $s, string $key, mixed $value): void
    {
        $boss = $s->boss ?? [];
        $boss[$key] = $value;
        $s->boss = $boss;
    }

    private static function essenceMax(BattleState $s): int
    {
        $essence = $s->snapshot['combat']['essence'] ?? null;
        return is_array($essence) && is_int($essence['max'] ?? null) ? $essence['max'] : throw new CorruptStateException('essence.max fehlt');
    }

    /**
     * @param array<mixed> $a
     * @return array<mixed>
     */
    private static function arr(array $a, string $key): array
    {
        return is_array($a[$key] ?? null) ? $a[$key] : throw new CorruptStateException('Bossdaten unvollständig: ' . $key);
    }

    /** @param array<mixed> $a */
    private static function int(array $a, string $key): int
    {
        return is_int($a[$key] ?? null) ? $a[$key] : throw new CorruptStateException('Bossdaten unvollständig: ' . $key);
    }

    /** @param array<mixed> $a */
    private static function str(array $a, string $key): string
    {
        return is_string($a[$key] ?? null) ? $a[$key] : throw new CorruptStateException('Bossdaten unvollständig: ' . $key);
    }
}
