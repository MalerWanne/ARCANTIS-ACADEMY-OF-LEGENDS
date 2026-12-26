<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

/**
 * Führt einen Zauber (Liste validierter Bausteine) gegen den aktuellen Kampfzustand aus.
 * Regeln nur aus BattleState::snapshot (Ruling 13), Zufall nur aus $rng.
 *
 * Ablauf von cast():
 * 1. Ziele: Jeder Baustein hat sein eigenes `target` (self, ally, all_allies, enemy, all_enemies, random_enemy),
 *    unabhängig vom Kartenziel. `enemy` nutzt $targetSlot; ist dieses Ziel besiegt, wechselt der Zauber auf den
 *    lebenden Gegner mit dem kleinsten Slot. Gibt es keinen lebenden Gegner, verpufft der ganze Zauber
 *    (`miss` mit reason `no_target`).
 * 2. Resonanz des Wirkers fortschreiben (gleiche Schule: Stufe +1 bis 3, sonst Neubeginn bei 0) → +8/+16/+24 %
 *    auf Schaden und Heilung dieses Zaubers.
 * 3. Trefferwurf: genau einer je Zauber, sofern er gegnerische Bausteine hat (Genauigkeit der Karte + Umbra-Schleier
 *    des Wirkers, gekappt 5–100). Fehlwurf hebt nur die gegnerischen Bausteine auf; Bausteine auf den Wirker und
 *    Verbündete wirken trotzdem (Ruling 5). Reine Selbst-/Verbündetenzauber würfeln nicht.
 * 4. Bausteine in Listenreihenfolge; Kritwurf je Schadensbaustein und Ziel; Schild absorbiert vor LP.
 *    Bedingungen (target_has_status, hp_below_pct) gelten gegen den Zustand zu Zauberbeginn.
 * 5. Reaktionsprüfung je getroffenem Gegner nach seinem ersten Schadenstreffer in diesem Zauber (höchstens eine).
 *    Auslösbar sind nur Status, die das Ziel schon vor dem Zauber trug (keine Kettenreaktion über Wildfeuer).
 *
 * Voraussetzung für Task 6: Kosten sind bereits bezahlt und die gespielte Karte liegt nicht mehr auf der Hand.
 */
final class EffectEngine
{
    private const HOSTILE = ['enemy', 'all_enemies', 'random_enemy'];

    /**
     * @param array<string, mixed> $spell Zauberdefinition (wie im Snapshot)
     * @param int|null $essencePaid bezahlte Essenz (Karte), steht dann als `essence` im Ereignis `cast`; null = Bossmechanik
     * @throws RuleViolation invalid_actor | invalid_target | event_budget
     */
    public static function cast(BattleState $s, int $actorSlot, array $spell, ?int $targetSlot, Rng $rng, EventLog $log, ?int $essencePaid = null): void
    {
        $actor = $s->participants[$actorSlot] ?? null;
        if ($actor === null || $actor->defeated) {
            throw new RuleViolation('invalid_actor');
        }
        $school = is_string($spell['school'] ?? null) ? $spell['school'] : throw new \InvalidArgumentException('Zauber ohne Schule');
        $key = is_string($spell['key'] ?? null) ? $spell['key'] : '';
        $effects = is_array($spell['effects'] ?? null) ? array_values($spell['effects']) : [];

        $hostile = false;
        $single = false;
        foreach ($effects as $e) {
            $t = is_array($e) ? ($e['target'] ?? null) : null;
            $hostile = $hostile || in_array($t, self::HOSTILE, true);
            $single = $single || $t === 'enemy';
        }
        $primary = null;
        if ($hostile) {
            if ($single && $targetSlot !== null) {
                $chosen = $s->participants[$targetSlot] ?? null;
                if ($chosen === null || $chosen->team === $actor->team) {
                    throw new RuleViolation('invalid_target');
                }
                $primary = $chosen->defeated ? null : $targetSlot;
            }
            $primary ??= self::livingOpponents($s, $actor)[0] ?? null;
        }

        $stage = self::advanceResonance($s, $actor, $school);
        $log->push('cast', [
            'actor' => $actorSlot, 'spell' => $key, 'school' => $school,
            'target' => $hostile ? $primary : ($targetSlot ?? $actorSlot), 'resonance' => $stage,
        ] + ($essencePaid !== null ? ['essence' => $essencePaid] : []));
        if ($hostile && $primary === null) {
            $log->push('miss', ['actor' => $actorSlot, 'target' => null, 'reason' => 'no_target']);
            return;
        }

        $hit = true;
        if ($hostile) {
            $accuracy = (is_int($spell['accuracy'] ?? null) ? $spell['accuracy'] : 100)
                + StatusEngine::modifier($s, $actor, 'accuracy_pct');
            $hit = Formulas::hitRoll($rng, $accuracy, 0);
            $log->push($hit ? 'hit' : 'miss', ['actor' => $actorSlot, 'target' => $primary] + ($hit ? [] : ['reason' => 'roll']));
        }

        $resonancePct = self::resonancePct($s, $stage);
        // Zustand zu Zauberbeginn: Grundlage für Bedingungen und für auslösbare Reaktionsstatus
        $preCast = [];
        foreach ($s->participants as $slot => $p) {
            $preCast[$slot] = ['hp' => $p->hp, 'hpMax' => $p->hpMax, 'keys' => array_column($p->statuses, 'key')];
        }
        $reacted = [];
        foreach ($effects as $effect) {
            if (!is_array($effect)) {
                continue;
            }
            $kind = is_string($effect['target'] ?? null) ? $effect['target'] : 'self';
            $isHostile = in_array($kind, self::HOSTILE, true);
            if ($isHostile && !$hit) {
                continue;
            }
            foreach (self::targets($s, $actor, $kind, $primary, $targetSlot, $rng) as $slot) {
                $target = $s->participants[$slot];
                if ($target->defeated || !self::conditionMet($effect, $preCast[$slot], $stage)) {
                    continue;
                }
                $struck = self::applyEffect($s, $actor, $slot, $effect, $school, $resonancePct, $rng, $log);
                if ($struck && $isHostile && !isset($reacted[$slot]) && !$s->participants[$slot]->defeated) {
                    $reacted[$slot] = true;
                    Reactions::check($s, $actorSlot, $school, $slot, $rng, $log, $preCast[$slot]['keys']);
                }
            }
        }
    }

    /**
     * Fügt fertig berechneten Schaden zu: Schadensreduktion (nach Resistenz), Schild absorbiert vor LP,
     * Runenschild des Bosses (BossRules), Bossschwelle (Überschuss verfällt, Feld `overflow`), LP nie negativ, bei 0 LP `defeat`. Ereignisse: absorb, shield_break, $eventType (sofern nicht ganz absorbiert), defeat.
     * @param array<string, mixed> $extra zusätzliche Felder des Schadensereignisses
     * @return int verursachter Schaden (absorbiert + LP-Verlust, ohne Überschuss)
     */
    public static function applyDamage(
        BattleState $s,
        ?int $sourceSlot,
        int $targetSlot,
        int $amount,
        ?string $school,
        EventLog $log,
        string $eventType = 'damage',
        array $extra = [],
    ): int {
        $t = StatusEngine::participant($s, $targetSlot);
        if ($t->defeated) {
            return 0;
        }
        $reduction = min(100, max(0, StatusEngine::modifier($s, $t, 'damage_taken_pct')));
        $amount = intdiv(max(0, $amount) * (100 - $reduction), 100);
        $amount = BossRules::runeShield($s, $targetSlot, $amount, $school, $log);
        $absorbed = 0;
        foreach ($t->statuses as $idx => $inst) {
            $rule = StatusEngine::def($s, $inst['key'])['rule'] ?? null;
            if ($amount <= 0 || !is_array($rule) || ($rule['kind'] ?? null) !== 'absorb') {
                continue;
            }
            $a = min($inst['value'], $amount);
            $amount -= $a;
            $absorbed += $a;
            $remaining = $inst['value'] - $a;
            $log->push('absorb', ['target' => $targetSlot, 'key' => $inst['key'], 'amount' => $a, 'remaining' => $remaining]);
            if ($remaining <= 0) {
                array_splice($t->statuses, $idx, 1);
                $log->push('shield_break', ['target' => $targetSlot, 'key' => $inst['key']]);
            } else {
                $t->statuses[$idx]['value'] = $remaining;
            }
            break;
        }
        // Bossschwelle (Spec 14.6): Schaden endet an der Schwelle, der Überschuss verfällt
        $loss = max(0, min($t->hp - BossRules::hpFloor($s, $targetSlot), $amount));
        if ($loss < $amount && $loss < $t->hp) {
            $extra['overflow'] = $amount - $loss;
        }
        $t->hp -= $loss;
        if ($loss > 0 || $absorbed === 0) {
            $log->push($eventType, $extra + [
                'source' => $sourceSlot, 'target' => $targetSlot, 'amount' => $loss, 'school' => $school, 'hp' => $t->hp,
            ]);
        }
        if ($t->hp === 0) {
            $t->defeated = true;
            $t->statuses = [];
            $log->push('defeat', ['slot' => $targetSlot, 'by' => $sourceSlot]);
        }
        return $absorbed + $loss;
    }

    /**
     * Heilt bis zum Maximum.
     * @param array<string, mixed> $extra
     * @return int tatsächlich geheilte LP
     */
    public static function applyHeal(BattleState $s, ?int $sourceSlot, int $targetSlot, int $amount, EventLog $log, string $eventType = 'heal', array $extra = []): int
    {
        $t = StatusEngine::participant($s, $targetSlot);
        if ($t->defeated) {
            return 0;
        }
        $healed = min(max(0, $amount), $t->hpMax - $t->hp);
        $t->hp += $healed;
        $log->push($eventType, $extra + ['source' => $sourceSlot, 'target' => $targetSlot, 'amount' => $healed, 'hp' => $t->hp]);
        return $healed;
    }

    /**
     * Schaden einer Schule ohne Wirkerboni (Ablaufschaden der Zeitrunen): Kreis (nur mit Charakter als Quelle), Verwundbarkeit, Resistenz.
     * Ohne Schule (null) bleibt der Grundwert unverändert.
     */
    public static function schoolDamage(BattleState $s, ?int $sourceSlot, int $targetSlot, int $base, ?string $school): int
    {
        if ($school === null) {
            return max(0, $base);
        }
        $t = StatusEngine::participant($s, $targetSlot);
        $source = $sourceSlot !== null ? ($s->participants[$sourceSlot] ?? null) : null;
        $bonus = self::circleBonus($s, $source, $school, $t)
            + StatusEngine::modifier($s, $t, 'school_damage_taken_pct', $school);
        return Formulas::damage($base, $bonus, StatusEngine::modifier($s, $t, 'resistance', $school), 0);
    }

    /**
     * Kreis-Modifikator eines Treffers, genau einmal je Paarung (Formulas::circleOnce): nur Schaden eines Charakters
     * bekommt ±Kreis; Gegner, Beschwörungen und Schaden ohne bekannten Wirker (null) nicht.
     */
    public static function circleBonus(BattleState $s, ?Participant $attacker, string $school, Participant $target): int
    {
        $creature = $attacker === null || $attacker->enemyKey !== null;
        return Formulas::circleOnce($school, $target->school, $creature, self::circleConfig($s));
    }

    /** Zieht bis zu $count Karten (Hand höchstens handSize); leerer Ziehstapel → gemischte Ablage (Seed). */
    public static function drawCards(BattleState $s, int $slot, int $count, Rng $rng, EventLog $log): int
    {
        $p = StatusEngine::participant($s, $slot);
        $handSize = self::combatInt($s, 'handSize', 5);
        $drawn = 0;
        for ($i = 0; $i < $count && count($p->hand) < $handSize; $i++) {
            if ($p->deck === []) {
                if ($p->discard === []) {
                    break;
                }
                $p->deck = self::reshuffle($s, $p->discard, $rng);
                $p->discard = [];
            }
            $card = array_shift($p->deck);
            if ($card === null) {
                break;
            }
            $p->hand[] = $card;
            $drawn++;
        }
        if ($drawn > 0) {
            $log->push('draw', ['slot' => $slot, 'count' => $drawn]);
        }
        return $drawn;
    }

    /**
     * Ablage → Ziehstapel: gemischt per Seed; im Tutorial (Ruling 28) ohne Zufall in der festen Lehrreihenfolge, d. h.
     * nach Karten-ID (IDs werden beim Start in Deckreihenfolge vergeben).
     * @param list<array{id: string, spell: string}> $discard
     * @return list<array{id: string, spell: string}>
     */
    public static function reshuffle(BattleState $s, array $discard, Rng $rng): array
    {
        if ($s->kind !== 'tutorial') {
            return $rng->shuffle($discard);
        }
        usort($discard, static fn (array $a, array $b): int => (int) substr($a['id'], 2) <=> (int) substr($b['id'], 2));
        return $discard;
    }

    /** Setzt die Resonanzkette zurück (Runde ohne Zauber; aufgerufen von der Rundenauflösung). */
    public static function resetResonance(Participant $p): void
    {
        $p->resonance = ['school' => null, 'count' => 0];
    }

    // ---------------------------------------------------------------------------------------------

    /**
     * @param array<string, mixed> $effect
     * @return bool true, wenn ein Schadens-/Entzugsbaustein das Ziel getroffen hat (Reaktionsprüfung)
     */
    private static function applyEffect(
        BattleState $s,
        Participant $actor,
        int $slot,
        array $effect,
        string $school,
        int $resonancePct,
        Rng $rng,
        EventLog $log,
    ): bool {
        $type = $effect['type'] ?? null;
        $int = static fn (string $k, int $d = 0): int => is_int($effect[$k] ?? null) ? $effect[$k] : $d;
        switch ($type) {
            case 'damage':
                self::spellDamage($s, $actor, $slot, $int('base'), $school, $resonancePct, $rng, $log);
                return true;
            case 'drain':
                $dealt = self::spellDamage($s, $actor, $slot, $int('base'), $school, $resonancePct, $rng, $log);
                if ($dealt > 0) {
                    self::applyHeal($s, $actor->slot, $actor->slot, intdiv($dealt * $int('healPct'), 100), $log);
                }
                return true;
            case 'heal':
                self::applyHeal($s, $actor->slot, $slot, Formulas::heal($int('base'), 0, $resonancePct), $log);
                return false;
            case 'shield':
                StatusEngine::apply($s, $slot, 'shield', $int('duration', 1), 1, $actor->slot, $log, 0, $int('base'));
                return false;
            case 'status':
                $statusKey = is_string($effect['status'] ?? null) ? $effect['status'] : throw new \InvalidArgumentException('status fehlt');
                $statusSchool = is_string($effect['school'] ?? null) ? $effect['school'] : null;
                StatusEngine::apply($s, $slot, $statusKey, $int('duration', 1), $int('stacks', 1), $actor->slot, $log, 0, $int('value'), $statusSchool);
                return false;
            case 'cleanse':
                StatusEngine::remove($s, $slot, 'debuff', $int('count', 1), 'cleanse', $log);
                return false;
            case 'modify_duration':
                $side = ($effect['side'] ?? null) === 'buffs' ? 'buff' : 'debuff';
                StatusEngine::modifyDuration($s, $slot, $side, $int('delta'), $log);
                return false;
            case 'essence':
                $p = $s->participants[$slot];
                $max = self::essenceMax($s);
                $new = max(0, min($max, $p->essence + $int('delta')));
                $delta = $new - $p->essence;
                $p->essence = $new;
                $log->push('essence_gain', ['slot' => $slot, 'amount' => $delta, 'essence' => $new]);
                return false;
            case 'draw':
                self::drawCards($s, $slot, $int('count', 1), $rng, $log);
                return false;
            default:
                throw new \InvalidArgumentException('Unbekannter Baustein: ' . (is_string($type) ? $type : '?'));
        }
    }

    /**
     * Zauberschaden nach COMBAT_SYSTEM.md §8: Basis × (100 + Resonanz + Verstärkung − Schwächung + Kreis + Verwundbarkeit)/100
     * × (100 − Resistenz)/100, Krit × 150/100, danach Schadensreduktion/Schild (applyDamage) und Lebensraub des Wirkers.
     */
    private static function spellDamage(BattleState $s, Participant $actor, int $slot, int $base, string $school, int $resonancePct, Rng $rng, EventLog $log): int
    {
        $t = $s->participants[$slot];
        $bonus = $resonancePct
            + StatusEngine::modifier($s, $actor, 'damage_dealt_pct')
            + BossRules::damageDealtPct($s, $actor->slot)
            + self::circleBonus($s, $actor, $school, $t)
            + StatusEngine::modifier($s, $t, 'school_damage_taken_pct', $school);
        $amount = Formulas::damage($base, $bonus, StatusEngine::modifier($s, $t, 'resistance', $school), 0);
        $crit = Formulas::critRoll($rng, StatusEngine::modifier($s, $actor, 'crit_pct'), 0);
        if ($crit) {
            $amount = Formulas::crit($amount);
            $log->push('crit', ['actor' => $actor->slot, 'target' => $slot]);
        }
        $dealt = self::applyDamage($s, $actor->slot, $slot, $amount, $school, $log, 'damage', ['crit' => $crit]);
        $lifesteal = StatusEngine::modifier($s, $actor, 'lifesteal_pct');
        if ($lifesteal > 0 && $dealt > 0 && !$actor->defeated) {
            self::applyHeal($s, $actor->slot, $actor->slot, intdiv($dealt * $lifesteal, 100), $log);
        }
        return $dealt;
    }

    /** @return list<int> */
    private static function targets(BattleState $s, Participant $actor, string $kind, ?int $primary, ?int $chosen, Rng $rng): array
    {
        switch ($kind) {
            case 'self':
                return [$actor->slot];
            case 'ally':
                $c = $chosen !== null ? ($s->participants[$chosen] ?? null) : null;
                return [$c !== null && $c->team === $actor->team && !$c->defeated ? $c->slot : $actor->slot];
            case 'all_allies':
                $out = [];
                foreach ($s->participants as $slot => $p) {
                    if ($p->team === $actor->team && !$p->defeated) {
                        $out[] = $slot;
                    }
                }
                return $out;
            case 'enemy':
                return $primary === null ? [] : [$primary];
            case 'all_enemies':
                return self::livingOpponents($s, $actor);
            case 'random_enemy':
                $living = self::livingOpponents($s, $actor);
                return $living === [] ? [] : [$living[$rng->int(0, count($living) - 1)]];
            default:
                throw new \InvalidArgumentException('Unbekanntes Bausteinziel: ' . $kind);
        }
    }

    /**
     * Bedingungen gelten gegen den Zustand des Bausteinziels zu Zauberbeginn (sonst hebt z. B. die erste Heilung des
     * Sonnenphönix die „in Not“-Bedingung der zweiten auf); Resonanz = Stufe dieses Zaubers.
     * @param array<string, mixed> $effect
     * @param array{hp: int, hpMax: int, keys: list<string>} $before
     */
    private static function conditionMet(array $effect, array $before, int $stage): bool
    {
        $c = $effect['condition'] ?? null;
        if (!is_array($c) || $c === []) {
            return true;
        }
        if (is_string($c['target_has_status'] ?? null)) {
            return in_array($c['target_has_status'], $before['keys'], true);
        }
        if (is_int($c['resonance_at_least'] ?? null)) {
            return $stage >= $c['resonance_at_least'];
        }
        if (is_int($c['hp_below_pct'] ?? null)) {
            return $before['hp'] * 100 < $before['hpMax'] * $c['hp_below_pct'];
        }
        throw new \InvalidArgumentException('Unbekannte Bedingung');
    }

    /** @return list<int> lebende Gegner des Teilnehmers, aufsteigend nach Slot */
    public static function livingOpponents(BattleState $s, Participant $of): array
    {
        $out = [];
        foreach ($s->participants as $slot => $p) {
            if ($p->team !== $of->team && !$p->defeated) {
                $out[] = $slot;
            }
        }
        sort($out);
        return $out;
    }

    private static function advanceResonance(BattleState $s, Participant $actor, string $school): int
    {
        $max = count(self::resonanceTable($s));
        $count = $actor->resonance['school'] === $school ? min($max, $actor->resonance['count'] + 1) : 0;
        $actor->resonance = ['school' => $school, 'count' => $count];
        return $count;
    }

    private static function resonancePct(BattleState $s, int $stage): int
    {
        return $stage > 0 ? (self::resonanceTable($s)[$stage - 1] ?? 0) : 0;
    }

    /** @return list<int> */
    private static function resonanceTable(BattleState $s): array
    {
        $combat = $s->snapshot['combat'] ?? null;
        $table = is_array($combat) ? ($combat['resonancePct'] ?? null) : null;
        if (!is_array($table) || !array_is_list($table)) {
            throw new CorruptStateException('resonancePct fehlt im Snapshot');
        }
        return array_map(static fn (mixed $v): int => is_int($v) ? $v : 0, $table);
    }

    /** @return array<string, mixed> */
    private static function circleConfig(BattleState $s): array
    {
        $combat = $s->snapshot['combat'] ?? null;
        $circle = is_array($combat) ? ($combat['circle'] ?? null) : null;
        if (!is_array($circle)) {
            throw new CorruptStateException('circle fehlt im Snapshot');
        }
        return $circle;
    }

    private static function essenceMax(BattleState $s): int
    {
        $combat = $s->snapshot['combat'] ?? null;
        $essence = is_array($combat) ? ($combat['essence'] ?? null) : null;
        return is_array($essence) && is_int($essence['max'] ?? null) ? $essence['max'] : 10;
    }

    private static function combatInt(BattleState $s, string $key, int $default): int
    {
        $combat = $s->snapshot['combat'] ?? null;
        return is_array($combat) && is_int($combat[$key] ?? null) ? $combat[$key] : $default;
    }
}
