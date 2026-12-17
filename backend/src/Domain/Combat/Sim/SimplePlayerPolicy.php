<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Sim;

use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\EffectEngine;
use Arcantis\Domain\Combat\Engine\Participant;
use Arcantis\Domain\Combat\Engine\Rng;
use Arcantis\Domain\Combat\Engine\RoundResolver;
use Arcantis\Domain\Combat\Engine\StatusEngine;

/**
 * Einfache Spielerstrategie für `sim:combat` (Spec 9.7 „einfache Spielstrategie“). Liest nur, was der Spieler im Spiel
 * auch sieht: eigene Hand/Essenz/Mana/LP, LP und Status der Gegner, Ankündigungen (Gegner-Ankündigung, Urteil des
 * Bosses, Wuchtschlag der Trainingspuppe), Schildschule des Bosses. Kein Kartentausch.
 *
 * Reihenfolge (erste zutreffende Regel gewinnt):
 * 1. Schild: Ein angekündigter Schlag ist in dieser Runde fällig → bezahlbare Schildkarte (größter Schild).
 * 2. Heilen: LP unter 40 % → bezahlbare Karte mit der größten Heilung (Sofortheilung + Regeneration), ohne
 *    Heilkarte die mit dem größten Schild (nur, wenn kein Schild besteht).
 * 3. Signatur: auf der Hand und bezahlbar → wirken. Ist sie nur mangels Essenz nicht bezahlbar (Mana reicht, Kosten ≤
 *    Essenzmaximum), wird Essenz angespart (Aussetzen) – außer die eigenen LP liegen unter 50 %, der erwartete Schaden
 *    der besten bezahlbaren Schadenskarte (Fläche: Summe über alle Gegner) erreicht die LP des schwächsten Gegners, oder
 *    die Rest-LP aller Gegner sind höchstens fehlende Essenz × dieser Schaden (dann ist der Gegner vor der Signatur
 *    ohnehin besiegt); dann geht es mit Regel 4/5 weiter.
 * 4. Partnerreaktion: Ein Gegner trägt den Status der Partnerschule und eine bezahlbare Karte der auslösenden Schule
 *    trifft ihn → diese Karte auf ihn, aber nur, wenn ihr erwarteter Wert (eigener Schaden am Ziel + Reaktionsschaden +
 *    Folgeschaden einer Ausbreitung über alle Gegner + Lebensraub − Restschaden des verbrauchten Status, × Trefferchance)
 *    mindestens dem der besten Schadenskarte aus Regel 5 entspricht (Fix-Runde 1: keine Reaktion, die Schaden kostet).
 * 5. Schaden: bezahlbare Karte mit dem größten erwarteten Schaden (Basisschaden × Trefferchance, Fläche × Zahl der
 *    lebenden Gegner, Bedingungen gegen den aktuellen Zustand, Runenschild des Bosses mit 25 % Durchlass, Folgeschaden
 *    von Verbrennung/Fluch/Zeitrunen, Reaktionsschaden, wenn die Karte den Status für eine Partnerkarte der Hand legt); Gleichstand →
 *    günstigere, dann frühere Handkarte. Einzelziel = lebender Gegner mit den wenigsten LP (kleinerer Slot zuerst).
 * 6. Handumlauf: Ist keine Schadenskarte bezahlbar, die günstigste andere bezahlbare Karte außer der Signatur (Schild,
 *    Heilung, Verstärkung) – sonst verstopft eine Hand voller Schutzkarten dauerhaft (mercy_draw greift nur ohne
 *    bezahlbare Karte). Sonst Aussetzen.
 *
 * Deterministisch: $rng wird nicht benutzt (Schnittstelle für künftige zufällige Profile).
 */
final class SimplePlayerPolicy
{
    private const HEAL_BELOW_PCT = 40;
    private const SAVE_FROM_PCT = 50;
    private const HOSTILE = ['enemy', 'all_enemies', 'random_enemy'];

    /**
     * @return array{action: string, cardInstance?: string, targetSlot?: int|null}
     */
    public static function choose(BattleState $s, int $slot, Rng $rng): array
    {
        $me = $s->participants[$slot] ?? null;
        if ($me === null || $me->defeated) {
            return ['action' => 'pass'];
        }
        $opponents = EffectEngine::livingOpponents($s, $me);
        if ($opponents === []) {
            return ['action' => 'pass'];
        }
        $hand = [];
        foreach ($me->hand as $i => $card) {
            $spell = RoundResolver::spell($s, $card['spell']);
            [$e, $m] = RoundResolver::cost($spell);
            $hand[] = ['i' => $i, 'id' => $card['id'], 'spell' => $spell, 'essence' => $e, 'mana' => $m,
                'affordable' => $e <= $me->essence && $m <= $me->mana];
        }
        $affordable = array_values(array_filter($hand, static fn (array $c): bool => $c['affordable']));

        // 1. Schild gegen einen angekündigten Schlag
        if (self::strikeDue($s, $me)) {
            $best = self::bestBy($affordable, static fn (array $c): float => self::sum($c['spell'], 'shield', ['self', 'ally']));
            if ($best !== null) {
                return self::cast($s, $me, $best, $opponents);
            }
        }
        // 2. Heilen unter 40 % LP
        if ($me->hp * 100 < $me->hpMax * self::HEAL_BELOW_PCT) {
            $best = self::bestBy($affordable, static fn (array $c): float => self::healValue($c['spell']))
                ?? (StatusEngine::has($me, 'shield') ? null : self::bestBy($affordable, static fn (array $c): float => self::sum($c['spell'], 'shield', ['self', 'ally'])));
            if ($best !== null) {
                return self::cast($s, $me, $best, $opponents);
            }
        }
        $bestDamage = self::bestBy($affordable, static fn (array $c): float => self::expectedDamage($s, $me, $c['spell'], $opponents));
        // 3. Signatur
        foreach ($hand as $c) {
            if (!self::hasTag($c['spell'], 'signature')) {
                continue;
            }
            if ($c['affordable']) {
                return self::cast($s, $me, $c, $opponents);
            }
            $max = RoundResolver::essenceMax($s);
            $missing = $c['essence'] - $me->essence;
            $best = $bestDamage !== null ? self::expectedDamage($s, $me, $bestDamage['spell'], $opponents) : 0.0;
            // Ansparen lohnt nur bei mindestens halben LP, solange die erwartete Wirkung der besten Karte den schwächsten
            // Gegner nicht erreicht und die Gegner die Wartezeit mit ihr überstehen würden
            if ($c['mana'] <= $me->mana && $c['essence'] <= $max && $me->hp * 100 >= $me->hpMax * self::SAVE_FROM_PCT
                && self::weakestHp($s, $opponents) > $best && self::opponentsHp($s, $opponents) > $missing * $best) {
                return ['action' => 'pass'];
            }
        }
        // 4. Partnerreaktion auslösen, wenn sie mindestens so viel bringt wie die beste Schadenskarte
        $bestValue = $bestDamage !== null ? self::expectedDamage($s, $me, $bestDamage['spell'], $opponents) : 0.0;
        foreach ($opponents as $t) {
            foreach ($affordable as $c) {
                if (self::hitsTarget($c['spell']) && self::triggersReaction($s, $c['spell'], $s->participants[$t])
                    && self::reactionValue($s, $me, $c['spell'], $opponents, $t) >= $bestValue) {
                    return self::cast($s, $me, $c, $opponents, $t);
                }
            }
        }
        // 5. größte bezahlbare Schadenskarte
        if ($bestDamage !== null && self::expectedDamage($s, $me, $bestDamage['spell'], $opponents) > 0) {
            return self::cast($s, $me, $bestDamage, $opponents);
        }
        // 6. Handumlauf: keine Schadenskarte bezahlbar → günstigste andere bezahlbare Karte (Schild, Heilung, Verstärkung)
        $cheapest = null;
        foreach ($affordable as $c) {
            if (!self::hasTag($c['spell'], 'signature') && ($cheapest === null || $c['essence'] < $cheapest['essence'])) {
                $cheapest = $c;
            }
        }
        return $cheapest !== null ? self::cast($s, $me, $cheapest, $opponents) : ['action' => 'pass'];
    }

    /** Ein gegen $me angekündigter Schlag wird in dieser Runde ausgeführt. */
    public static function strikeDue(BattleState $s, Participant $me): bool
    {
        foreach ($s->participants as $slot => $p) {
            if ($p->team === $me->team || $p->defeated) {
                continue;
            }
            $memo = $s->ai[$slot] ?? null;
            if (is_array($memo) && ($memo['round'] ?? null) === $s->round) {
                return true;
            }
        }
        $boss = $s->boss;
        if (is_array($boss) && ($boss['judgementRound'] ?? null) === $s->round && ($boss['phase'] ?? null) === 3) {
            return true;
        }
        return is_array($s->tutorial) && is_string($s->tutorial['announced'] ?? null);
    }

    // ---------------------------------------------------------------------------------------------

    /**
     * @param array{id: string, spell: array<string, mixed>} $c
     * @param list<int> $opponents
     * @return array{action: string, cardInstance: string, targetSlot: int|null}
     */
    private static function cast(BattleState $s, Participant $me, array $c, array $opponents, ?int $target = null): array
    {
        $targetSlot = null;
        if (($c['spell']['target'] ?? null) === 'enemy') {
            $targetSlot = $target ?? self::weakest($s, $opponents);
        } elseif (($c['spell']['target'] ?? null) === 'ally') {
            $targetSlot = $me->slot;
        }
        return ['action' => 'cast', 'cardInstance' => $c['id'], 'targetSlot' => $targetSlot];
    }

    /** @param list<int> $opponents */
    private static function weakest(BattleState $s, array $opponents): int
    {
        $best = $opponents[0];
        foreach ($opponents as $slot) {
            if ($s->participants[$slot]->hp < $s->participants[$best]->hp) {
                $best = $slot;
            }
        }
        return $best;
    }

    /** @param list<int> $opponents */
    private static function weakestHp(BattleState $s, array $opponents): int
    {
        $min = PHP_INT_MAX;
        foreach ($opponents as $slot) {
            $min = min($min, $s->participants[$slot]->hp);
        }
        return $min;
    }

    /** @param list<int> $opponents */
    private static function opponentsHp(BattleState $s, array $opponents): int
    {
        $sum = 0;
        foreach ($opponents as $slot) {
            $sum += $s->participants[$slot]->hp;
        }
        return $sum;
    }

    /**
     * Höchster Wert > 0; Gleichstand → günstigere, dann frühere Karte.
     * @template T of array{i: int, essence: int}
     * @param list<T> $cards
     * @param callable(T): float $value
     * @return T|null
     */
    private static function bestBy(array $cards, callable $value): ?array
    {
        $bestIdx = null;
        $bestValue = 0.0;
        foreach ($cards as $idx => $c) {
            $v = $value($c);
            if ($v <= 0) {
                continue;
            }
            if ($bestIdx === null || $v > $bestValue + 1e-9
                || (abs($v - $bestValue) <= 1e-9 && $c['essence'] < $cards[$bestIdx]['essence'])) {
                $bestIdx = $idx;
                $bestValue = $v;
            }
        }
        return $bestIdx === null ? null : $cards[$bestIdx];
    }

    /**
     * Erwarteter Schaden der Karte gegen den aktuellen Zustand (ohne Krit und Kreis): Treffer (Basis, Fläche × lebende
     * Gegner, höchstens Rest-LP, Runenschild 25 %) plus Folgeschaden ihrer Status (Verbrennung/Gift Wert × Stapel ×
     * Dauer, Fluch steigend, Zeitrunen Wert) plus Reaktionsschaden, wenn sie einen Reaktionsstatus legt, den eine andere
     * Handkarte auslösen kann; alles × Trefferchance.
     * @param array<string, mixed> $spell
     * @param list<int> $opponents
     */
    private static function expectedDamage(BattleState $s, Participant $me, array $spell, array $opponents, ?int $single = null): float
    {
        $hit = self::hitChance($s, $me, $spell);
        $school = is_string($spell['school'] ?? null) ? $spell['school'] : '';
        $single ??= self::weakest($s, $opponents);
        $sum = 0.0;
        foreach (self::effects($spell) as $e) {
            $type = $e['type'] ?? null;
            $kind = $e['target'] ?? null;
            if (!in_array($kind, self::HOSTILE, true)) {
                continue;
            }
            $targets = $kind === 'all_enemies' ? $opponents : [$single];
            foreach ($targets as $t) {
                $tp = $s->participants[$t];
                if (!self::conditionMet($e, $me, $tp, $school)) {
                    continue;
                }
                if ($type === 'damage' || $type === 'drain') {
                    $base = is_int($e['base'] ?? null) ? $e['base'] : 0;
                    $factor = is_array($s->boss) && ($s->boss['slot'] ?? null) === $t && ($s->boss['shieldSchool'] ?? null) === $school ? 0.25 : 1.0;
                    $sum += min($tp->hp, $base) * $factor;
                } elseif ($type === 'status' && is_string($e['status'] ?? null)) {
                    $sum += self::statusDamage($s, $me, $e, $tp);
                }
            }
        }
        return $sum * $hit;
    }

    /** @param array<string, mixed> $spell */
    private static function hitChance(BattleState $s, Participant $me, array $spell): float
    {
        $accuracy = is_int($spell['accuracy'] ?? null) ? $spell['accuracy'] : 100;
        return max(5, min(100, $accuracy + StatusEngine::modifier($s, $me, 'accuracy_pct'))) / 100;
    }

    /**
     * Erwarteter Wert einer Karte, die am Gegner $t eine Reaktion auslöst: eigener Schaden am Ziel plus (× Trefferchance)
     * Reaktionsschaden, Folgeschaden der Ausbreitung (Wert × Stapel × Dauer × lebende Gegner), Lebensraub, abzüglich
     * des Restschadens des verbrauchten Status (Wert × Stapel × Restdauer).
     * @param array<string, mixed> $spell
     * @param list<int> $opponents
     */
    private static function reactionValue(BattleState $s, Participant $me, array $spell, array $opponents, int $t): float
    {
        $own = self::expectedDamage($s, $me, $spell, $opponents, $t);
        $school = is_string($spell['school'] ?? null) ? $spell['school'] : '';
        $target = $s->participants[$t];
        $reactions = $s->snapshot['reactions'] ?? [];
        foreach (is_array($reactions) ? $reactions : [] as $r) {
            if (!is_array($r) || !is_array($r['pair'] ?? null) || !is_array($r['statusSchools'] ?? null)
                || !in_array($school, $r['pair'], true) || array_key_exists($school, $r['statusSchools'])) {
                continue;
            }
            foreach ($r['statusSchools'] as $keys) {
                foreach (is_array($keys) ? $keys : [] as $key) {
                    if (!is_string($key) || !StatusEngine::has($target, $key)) {
                        continue;
                    }
                    $values = is_array($r['values'] ?? null) ? $r['values'] : [];
                    $int = static fn (array $a, string $k): int => is_int($a[$k] ?? null) ? $a[$k] : 0;
                    $lost = 0;
                    $stacks = 1;
                    foreach ($target->statuses as $inst) {
                        if ($inst['key'] === $key) {
                            $stacks = $inst['stacks'];
                            $rule = StatusEngine::def($s, $key)['rule'] ?? null;
                            $lost = is_array($rule) && ($rule['kind'] ?? null) === 'dot' && !isset($inst['permanent'])
                                ? $inst['value'] * $inst['stacks'] * $inst['turns'] : 0;
                            break;
                        }
                    }
                    $damage = min($target->hp, $int($values, 'damage'));
                    $bonus = $damage + intdiv($damage * $int($values, 'healPct'), 100) - $lost;
                    $spread = $values['spread'] ?? null;
                    if (is_array($spread)) {
                        $n = ($spread['keepStacks'] ?? false) === true ? $stacks : 1;
                        $bonus += $int($spread, 'value') * $n * max(1, $int($spread, 'duration')) * count($opponents);
                    }
                    return $own + $bonus * self::hitChance($s, $me, $spell);
                }
            }
        }
        return $own;
    }

    /** @param array<string, mixed> $e Statusbaustein auf einen Gegner */
    private static function statusDamage(BattleState $s, Participant $me, array $e, Participant $t): float
    {
        $key = (string) $e['status'];
        $def = StatusEngine::def($s, $key);
        $rule = is_array($def['rule'] ?? null) ? $def['rule'] : [];
        $value = is_int($e['value'] ?? null) ? $e['value'] : 0;
        $turns = is_int($e['duration'] ?? null) ? $e['duration'] : 1;
        $stacks = is_int($e['stacks'] ?? null) ? $e['stacks'] : 1;
        $dmg = match ($rule['kind'] ?? null) {
            'dot' => (float) ($value * $stacks * $turns),
            'dot_escalating' => (float) ($value * intdiv($turns * ($turns + 1), 2)),
            'delayed_damage' => (float) $value,
            default => 0.0,
        };
        if (StatusEngine::has($t, $key)) {
            return $dmg;
        }
        // Reaktionsstatus, den eine Handkarte der Partnerschule auslösen kann
        $reactions = $s->snapshot['reactions'] ?? [];
        foreach (is_array($reactions) ? $reactions : [] as $r) {
            if (!is_array($r) || !is_array($r['statusSchools'] ?? null) || !is_array($r['pair'] ?? null)) {
                continue;
            }
            foreach ($r['statusSchools'] as $keys) {
                if (!is_array($keys) || !in_array($key, $keys, true)) {
                    continue;
                }
                foreach ($me->hand as $card) {
                    $other = RoundResolver::spell($s, $card['spell']);
                    $otherSchool = $other['school'] ?? null;
                    if (in_array($otherSchool, $r['pair'], true) && !array_key_exists((string) $otherSchool, $r['statusSchools']) && self::hitsTarget($other)) {
                        $values = is_array($r['values'] ?? null) ? $r['values'] : [];
                        return $dmg + (is_int($values['damage'] ?? null) ? $values['damage'] : 0);
                    }
                }
            }
        }
        return $dmg;
    }

    /** @param array<string, mixed> $e */
    private static function conditionMet(array $e, Participant $me, Participant $t, string $school): bool
    {
        $c = $e['condition'] ?? null;
        if (!is_array($c) || $c === []) {
            return true;
        }
        if (is_string($c['target_has_status'] ?? null)) {
            return StatusEngine::has($t, $c['target_has_status']);
        }
        if (is_int($c['resonance_at_least'] ?? null)) {
            $stage = $me->resonance['school'] === $school ? $me->resonance['count'] + 1 : 0;
            return $stage >= $c['resonance_at_least'];
        }
        if (is_int($c['hp_below_pct'] ?? null)) {
            return $t->hp * 100 < $t->hpMax * $c['hp_below_pct'];
        }
        return false;
    }

    /** @param array<string, mixed> $spell */
    private static function healValue(array $spell): float
    {
        $v = self::sum($spell, 'heal', ['self', 'ally', 'all_allies']);
        foreach (self::effects($spell) as $e) {
            if (($e['type'] ?? null) === 'status' && ($e['status'] ?? null) === 'regeneration' && in_array($e['target'] ?? null, ['self', 'ally'], true)) {
                $v += (is_int($e['value'] ?? null) ? $e['value'] : 0) * (is_int($e['duration'] ?? null) ? $e['duration'] : 1);
            }
        }
        return (float) $v;
    }

    /**
     * Summe der Grundwerte eines Bausteintyps mit einem der Ziele (ohne Bedingung).
     * @param array<string, mixed> $spell
     * @param list<string> $targets
     */
    private static function sum(array $spell, string $type, array $targets): float
    {
        $v = 0;
        foreach (self::effects($spell) as $e) {
            if (($e['type'] ?? null) === $type && in_array($e['target'] ?? null, $targets, true) && !is_array($e['condition'] ?? null)) {
                $v += is_int($e['base'] ?? null) ? $e['base'] : 0;
            }
        }
        return (float) $v;
    }

    /**
     * Die Karte würde mit ihrem ersten gegnerischen Schadenstreffer eine Reaktion am Ziel auslösen.
     * @param array<string, mixed> $spell
     */
    private static function triggersReaction(BattleState $s, array $spell, Participant $t): bool
    {
        $school = is_string($spell['school'] ?? null) ? $spell['school'] : '';
        $reactions = $s->snapshot['reactions'] ?? [];
        foreach (is_array($reactions) ? $reactions : [] as $r) {
            if (!is_array($r) || !is_array($r['pair'] ?? null) || !is_array($r['statusSchools'] ?? null)) {
                continue;
            }
            if (!in_array($school, $r['pair'], true) || array_key_exists($school, $r['statusSchools'])) {
                continue;
            }
            foreach ($r['statusSchools'] as $keys) {
                foreach (is_array($keys) ? $keys : [] as $key) {
                    if (is_string($key) && StatusEngine::has($t, $key)) {
                        return true;
                    }
                }
            }
        }
        return false;
    }

    /** @param array<string, mixed> $spell */
    private static function hitsTarget(array $spell): bool
    {
        foreach (self::effects($spell) as $e) {
            if (in_array($e['type'] ?? null, ['damage', 'drain'], true) && in_array($e['target'] ?? null, ['enemy', 'all_enemies'], true)) {
                return true;
            }
        }
        return false;
    }

    /** @param array<string, mixed> $spell */
    private static function hasTag(array $spell, string $tag): bool
    {
        return is_array($spell['tags'] ?? null) && in_array($tag, $spell['tags'], true);
    }

    /**
     * @param array<string, mixed> $spell
     * @return list<array<string, mixed>>
     */
    private static function effects(array $spell): array
    {
        $out = [];
        foreach (is_array($spell['effects'] ?? null) ? $spell['effects'] : [] as $e) {
            if (is_array($e)) {
                $out[] = $e;
            }
        }
        return $out;
    }
}
