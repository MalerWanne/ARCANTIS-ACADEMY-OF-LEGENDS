<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

use Arcantis\Domain\Combat\Content\SpellValidator;

/**
 * Gegner-KI (Spec 7.8): wählt beim Rundenbeginn eine Aktion nach denselben Regeln wie der Spieler – nur Karten der
 * eigenen Hand, bezahlbar mit eigener Essenz und eigenem Mana, gültiges Ziel. Sie liest vom Gegner nur öffentliche
 * Werte (LP, Status, Schule, Essenz), nie Hand, Ziehstapel oder Ablage des Spielers.
 *
 * Bewertung je Option (Karte × Ziel) aus drei Teilen, gewichtet nach dem ersten Profil (`snapshot.enemies[key].profile`):
 * - Schaden: erwarteter Schaden (Kreis wie EffectEngine::circleBonus, Verstärkung, Verwundbarkeit, Resistenz, Schadensreduktion, Trefferchance),
 *   höchstens die Rest-LP des Ziels, +30 bei erwartetem Todesstoß.
 * - Überleben: Heilung (nur fehlende LP; Ziel unter 50 % doppelt +20), Schild (je dringender, desto mehr), Reinigung,
 *   Lebensentzug, Schutzstatus.
 * - Effektnutzen: Statuswert nach dem Kartenbudget (BALANCING.md §8.5; bereits vorhandener Status nur 40 %),
 *   Essenzentzug (nur vorhandene Essenz des Ziels), Essenz, Karten ziehen, Dauerverschiebung.
 * Verhaltensprofile zusätzlich zur Gewichtung: `phased` (nur Fähigkeiten der aktuellen Bossphase aus
 * `BattleState::boss['phase']`), `charger` (spart, solange eine schwere Fähigkeit – Tag `heavy` – auf der Hand nicht
 * bezahlbar ist: nur kostenlose Karten oder Aussetzen), `announcer` (Fähigkeit mit Tag `announce`, die nächste Runde
 * bezahlbar ist: Ankündigung jetzt, Schlag genau in der Folgerunde; diese Runde nur, was die Reserve übrig lässt).
 * Fähigkeiten mit Tag `mechanic` (Bossmechanik ohne Handkarte, z. B. Urteil der Ewigkeit) wählt die KI nie.
 *
 * Zufall: genau eine Seed-Ziehung zwischen den besten 2 Optionen, und nur, wenn die zweite mindestens 75 % der
 * Bewertung der besten erreicht; sonst keine Ziehung. Ist die beste Bewertung ≤ 0, setzt die KI aus.
 *
 * Gedächtnis: die Ankündigung steht verdeckt in `BattleState::ai[slot]` {card, spell, round}. Die Rundenauflösung
 * (Task 6) sendet das Ereignis `announce` aus dem Rückgabefeld `announce`. choose() einmal je Runde und Gegner aufrufen.
 */
final class EnemyAi
{
    /** Gewichte [Schaden, Überleben, Effektnutzen] je Profil. */
    private const WEIGHTS = [
        'aggressive' => [1.3, 0.6, 0.8],
        'defensive' => [0.8, 1.4, 0.9],
        'healer' => [0.7, 1.3, 0.9],
        'controller' => [0.9, 0.8, 1.6],
        'charger' => [1.2, 0.7, 0.8],
        'announcer' => [1.1, 0.8, 0.9],
        'phased' => [1.1, 0.9, 1.0],
    ];
    private const CLOSE_PCT = 75;
    private const HOSTILE = ['enemy', 'all_enemies', 'random_enemy'];

    /**
     * `cancel` meldet einen fälligen angekündigten Schlag, der verfällt (Karte nicht mehr auf der Hand, nicht bezahlbar
     * oder kein gültiges Ziel); die Rundenauflösung sendet dafür `announce_cancel` mit Grund `not_castable`.
     * @return array{action: 'cast'|'pass', card?: string, target?: int, announce?: array{spell: string, round: int}, cancel?: array{spell: string}}
     */
    public static function choose(BattleState $s, int $slot, Rng $rng): array
    {
        $me = StatusEngine::participant($s, $slot);
        if ($me->defeated) {
            return ['action' => 'pass'];
        }
        $enemy = $me->enemyKey !== null ? StatusEngine::enemyDef($s, $me->enemyKey) : null;
        $profiles = self::profiles($enemy);
        $weights = self::WEIGHTS[$profiles[0]];
        $allowed = in_array('phased', $profiles, true) ? self::phaseAbilities($s, $enemy) : null;

        // 1. angekündigter Schlag ist fällig
        $memo = $s->ai[$slot] ?? null;
        $cancel = [];
        if (is_array($memo)) {
            $due = is_int($memo['round'] ?? null) ? $memo['round'] : 0;
            if ($due <= $s->round) {
                unset($s->ai[$slot]);
            }
            if ($due === $s->round) {
                $strike = self::bestFor($s, $me, $weights, $memo['card'] ?? null);
                if ($strike !== null) {
                    return self::result($strike);
                }
                // angekündigter Schlag nicht ausführbar: sichtbar verfallen lassen statt still zu verwerfen
                if (is_string($memo['spell'] ?? null)) {
                    $cancel = ['cancel' => ['spell' => $memo['spell']]];
                }
            }
        }

        $options = self::options($s, $me, $weights, $allowed);
        $result = [];
        $essenceBudget = $me->essence;
        $manaBudget = $me->mana;
        $exclude = null;

        // 2. Ankündigen: schwerer Schlag in der Folgerunde bezahlbar
        if (in_array('announcer', $profiles, true)) {
            $gain = self::essenceGain($s);
            foreach ($me->hand as $card) {
                $spell = self::spell($s, $card['spell']);
                if (!self::hasTag($spell, 'announce') || self::hasTag($spell, 'mechanic')
                    || ($allowed !== null && !in_array($card['spell'], $allowed, true))) {
                    continue;
                }
                [$e, $m] = self::cost($spell);
                if ($e <= $me->essence + $gain && $m <= $me->mana) {
                    $s->ai[$slot] = ['card' => $card['id'], 'spell' => $card['spell'], 'round' => $s->round + 1];
                    $result['announce'] = ['spell' => $card['spell'], 'round' => $s->round + 1];
                    $essenceBudget = $me->essence + $gain - $e;
                    $manaBudget = $me->mana - $m;
                    $exclude = $card['id'];
                    break;
                }
            }
        }

        // 3. Sparen: schwere Fähigkeit auf der Hand, aber noch nicht bezahlbar
        if ($exclude === null && in_array('charger', $profiles, true)) {
            $max = self::essenceMax($s);
            foreach ($me->hand as $card) {
                $spell = self::spell($s, $card['spell']);
                [$e, $m] = self::cost($spell);
                if (self::hasTag($spell, 'heavy') && !self::hasTag($spell, 'mechanic') && $e > $me->essence && $e <= $max && $m <= $me->mana
                    && ($allowed === null || in_array($card['spell'], $allowed, true))) {
                    $essenceBudget = 0;
                    break;
                }
            }
        }

        $options = array_values(array_filter(
            $options,
            static fn (array $o): bool => $o['card'] !== $exclude && $o['essence'] <= $essenceBudget && $o['mana'] <= $manaBudget,
        ));
        if ($options === [] || $options[0]['score'] <= 0) {
            return ['action' => 'pass'] + $result + $cancel;
        }
        $pick = $options[0];
        if (count($options) > 1 && $options[1]['score'] * 100 >= $options[0]['score'] * self::CLOSE_PCT) {
            $pick = $options[$rng->int(0, 1)];
        }
        return self::result($pick) + $result + $cancel;
    }

    // ---------------------------------------------------------------------------------------------

    /**
     * @param array{card: string, target: int|null} $o
     * @return array{action: 'cast', card: string, target?: int}
     */
    private static function result(array $o): array
    {
        return ['action' => 'cast', 'card' => $o['card']] + ($o['target'] !== null ? ['target' => $o['target']] : []);
    }

    /**
     * Beste Option für eine bestimmte Handkarte (fälliger angekündigter Schlag), sofern noch bezahlbar.
     * @param array{0: float, 1: float, 2: float} $w
     * @return array{card: string, target: int|null}|null
     */
    private static function bestFor(BattleState $s, Participant $me, array $w, mixed $cardId): ?array
    {
        foreach (self::options($s, $me, $w, null) as $o) {
            if ($o['card'] === $cardId) {
                return $o;
            }
        }
        return null;
    }

    /**
     * Alle bezahlbaren Optionen (je Zauber und Ziel nur die erste Karte), absteigend nach Bewertung, stabil.
     * @param array{0: float, 1: float, 2: float} $w
     * @param list<string>|null $allowed
     * @return list<array{card: string, target: int|null, score: float, essence: int, mana: int}>
     */
    private static function options(BattleState $s, Participant $me, array $w, ?array $allowed): array
    {
        $out = [];
        $seen = [];
        foreach ($me->hand as $card) {
            if ($allowed !== null && !in_array($card['spell'], $allowed, true)) {
                continue;
            }
            $spell = self::spell($s, $card['spell']);
            [$e, $m] = self::cost($spell);
            if ($e > $me->essence || $m > $me->mana || self::hasTag($spell, 'mechanic')) {
                continue;
            }
            foreach (self::targetsFor($s, $me, $spell) as $target) {
                $id = $card['spell'] . '@' . ($target ?? '-');
                if (isset($seen[$id])) {
                    continue;
                }
                $seen[$id] = true;
                $out[] = [
                    'card' => $card['id'], 'target' => $target, 'essence' => $e, 'mana' => $m,
                    'score' => round(self::score($s, $me, $spell, $target, $w), 3),
                ];
            }
        }
        $order = array_keys($out);
        usort($order, static fn (int $a, int $b): int => [$out[$b]['score'], $a] <=> [$out[$a]['score'], $b]);
        return array_map(static fn (int $i): array => $out[$i], $order);
    }

    /**
     * Kartenziel: bei einem `enemy`-Baustein jeder lebende Gegner, bei einem `ally`-Baustein jeder lebende Verbündete
     * (einschließlich sich selbst), sonst kein Ziel.
     * @param array<string, mixed> $spell
     * @return list<int|null>
     */
    private static function targetsFor(BattleState $s, Participant $me, array $spell): array
    {
        $kinds = array_map(static fn (mixed $e): mixed => is_array($e) ? ($e['target'] ?? null) : null, self::effects($spell));
        if (in_array('enemy', $kinds, true)) {
            return EffectEngine::livingOpponents($s, $me);
        }
        if (in_array('ally', $kinds, true)) {
            return self::livingAllies($s, $me);
        }
        return [null];
    }

    /**
     * @param array<string, mixed> $spell
     * @param array{0: float, 1: float, 2: float} $w
     */
    private static function score(BattleState $s, Participant $me, array $spell, ?int $target, array $w): float
    {
        $school = is_string($spell['school'] ?? null) ? $spell['school'] : 'neutral';
        $accuracy = is_int($spell['accuracy'] ?? null) ? $spell['accuracy'] : 100;
        $hit = max(5, min(100, $accuracy + StatusEngine::modifier($s, $me, 'accuracy_pct'))) / 100;
        $dmg = $surv = $util = 0.0;
        $opponents = EffectEngine::livingOpponents($s, $me);
        foreach (self::effects($spell) as $e) {
            $kind = is_string($e['target'] ?? null) ? $e['target'] : 'self';
            $slots = match ($kind) {
                'self' => [$me->slot],
                'ally' => [$target ?? $me->slot],
                'all_allies' => self::livingAllies($s, $me),
                'enemy' => $target !== null ? [$target] : [],
                default => $opponents,
            };
            $factor = ($kind === 'random_enemy' ? 1 / max(1, count($opponents)) : 1.0)
                * (in_array($kind, self::HOSTILE, true) ? $hit : 1.0);
            foreach ($slots as $slot) {
                $t = $s->participants[$slot] ?? null;
                if ($t === null || $t->defeated || !self::conditionMet($s, $me, $t, $e, $school)) {
                    continue;
                }
                [$d, $sv, $u] = self::effectScore($s, $me, $t, $e, $school);
                $dmg += $d * $factor;
                $surv += $sv * $factor;
                $util += $u * $factor;
            }
        }
        $survWeight = $w[1] * ($me->hp * 100 < $me->hpMax * 60 ? 1.5 : 1.0);
        return $w[0] * $dmg + $survWeight * $surv + $w[2] * $util;
    }

    /**
     * @param array<string, mixed> $e
     * @return array{0: float, 1: float, 2: float} [Schaden, Überleben, Effektnutzen]
     */
    private static function effectScore(BattleState $s, Participant $me, Participant $t, array $e, string $school): array
    {
        $int = static fn (string $k): int => is_int($e[$k] ?? null) ? $e[$k] : 0;
        $hostileTarget = $t->team !== $me->team;
        switch ($e['type'] ?? null) {
            case 'damage':
            case 'drain':
                $d = self::expectedDamage($s, $me, $t, $int('base'), $school);
                $dealt = min($d, $t->hp);
                $kill = $d >= $t->hp ? 30 : 0;
                $heal = ($e['type'] === 'drain') ? min(intdiv($dealt * $int('healPct'), 100), $me->hpMax - $me->hp) : 0;
                return [(float) ($dealt + $kill), (float) $heal, 0.0];
            case 'heal':
                $h = min($int('base'), $t->hpMax - $t->hp);
                if ($h > 0 && $t->hp * 2 < $t->hpMax) {
                    $h = $h * 2 + 20;
                }
                return [0.0, (float) $h, 0.0];
            case 'shield':
                $urgency = 0.5 + ($t->hpMax - $t->hp) / max(1, $t->hpMax);
                $has = StatusEngine::has($t, 'shield') ? 0.3 : 1.0;
                return [0.0, $int('base') * 0.9 * $urgency * $has, 0.0];
            case 'status':
                $key = is_string($e['status'] ?? null) ? $e['status'] : '';
                $def = StatusEngine::def($s, $key);
                $price = SpellValidator::effectValue(['target' => 'enemy'] + $e);
                if (StatusEngine::has($t, $key) && !str_starts_with(is_string($def['stacking'] ?? null) ? $def['stacking'] : '', 'stack:')) {
                    $price *= 0.4;
                }
                $buff = ($def['side'] ?? null) === 'buff';
                if ($buff === $hostileTarget) {
                    return [0.0, 0.0, 0.0]; // Stärkung auf Gegner / Schwächung auf Verbündete: kein Nutzen
                }
                $protective = in_array($def['category'] ?? null, ['protection', 'heal'], true);
                return $buff && $protective ? [0.0, $price, 0.0] : [0.0, 0.0, $price];
            case 'cleanse':
                $n = count(array_filter($t->statuses, static fn (array $i): bool => (StatusEngine::def($s, $i['key'])['side'] ?? null) === 'debuff'));
                return [0.0, 15.0 * min($n, $int('count')), 0.0];
            case 'essence':
                $delta = $int('delta');
                if ($delta < 0) {
                    return [0.0, 0.0, $hostileTarget ? 25.0 * min(-$delta, $t->essence) : 0.0];
                }
                return [0.0, 0.0, $hostileTarget ? 0.0 : 20.0 * min($delta, self::essenceMax($s) - $t->essence)];
            case 'draw':
                return [0.0, 0.0, 18.0 * $int('count')];
            case 'modify_duration':
                $side = ($e['side'] ?? null) === 'buffs' ? 'buff' : 'debuff';
                $n = count(array_filter($t->statuses, static fn (array $i): bool => (StatusEngine::def($s, $i['key'])['side'] ?? null) === $side));
                $useful = ($side === 'debuff') === $hostileTarget ? ($int('delta') > 0) : ($int('delta') < 0);
                return [0.0, 0.0, $n > 0 && $useful ? 12.0 * abs($int('delta')) : 0.0];
            default:
                return [0.0, 0.0, 0.0];
        }
    }

    /** Erwarteter Zauberschaden ohne Krit (wie EffectEngine, inkl. Schadensreduktion des Ziels, ohne Schild). */
    private static function expectedDamage(BattleState $s, Participant $me, Participant $t, int $base, string $school): int
    {
        $bonus = StatusEngine::modifier($s, $me, 'damage_dealt_pct')
            + EffectEngine::circleBonus($s, $me, $school, $t)
            + StatusEngine::modifier($s, $t, 'school_damage_taken_pct', $school);
        $amount = Formulas::damage($base, $bonus, StatusEngine::modifier($s, $t, 'resistance', $school), 0);
        $reduction = min(100, max(0, StatusEngine::modifier($s, $t, 'damage_taken_pct')));
        return intdiv($amount * (100 - $reduction), 100);
    }

    /** @param array<string, mixed> $e */
    private static function conditionMet(BattleState $s, Participant $me, Participant $t, array $e, string $school): bool
    {
        $c = $e['condition'] ?? null;
        if (!is_array($c) || $c === []) {
            return true;
        }
        if (is_string($c['target_has_status'] ?? null)) {
            return StatusEngine::has($t, $c['target_has_status']);
        }
        if (is_int($c['hp_below_pct'] ?? null)) {
            return $t->hp * 100 < $t->hpMax * $c['hp_below_pct'];
        }
        if (is_int($c['resonance_at_least'] ?? null)) {
            $stage = $me->resonance['school'] === $school ? $me->resonance['count'] + 1 : 0;
            return $stage >= $c['resonance_at_least'];
        }
        return false;
    }

    /**
     * @param array<string, mixed>|null $enemy
     * @return non-empty-list<key-of<self::WEIGHTS>>
     */
    private static function profiles(?array $enemy): array
    {
        $out = [];
        foreach (is_array($enemy['profile'] ?? null) ? $enemy['profile'] : [] as $p) {
            if (is_string($p) && isset(self::WEIGHTS[$p])) {
                $out[] = $p;
            }
        }
        return $out === [] ? ['aggressive'] : $out;
    }

    /**
     * Fähigkeiten der aktuellen Bossphase (`BattleState::boss['phase']`, Standard 1) aus `boss.phases[].abilities`.
     * @param array<string, mixed>|null $enemy
     * @return list<string>|null null = keine Einschränkung (keine Bossdaten)
     */
    private static function phaseAbilities(BattleState $s, ?array $enemy): ?array
    {
        $phases = is_array($enemy['boss'] ?? null) && is_array($enemy['boss']['phases'] ?? null) ? $enemy['boss']['phases'] : null;
        if ($phases === null) {
            return null;
        }
        $current = is_int($s->boss['phase'] ?? null) ? $s->boss['phase'] : 1;
        foreach ($phases as $p) {
            if (is_array($p) && ($p['phase'] ?? null) === $current && is_array($p['abilities'] ?? null)) {
                return array_values(array_filter($p['abilities'], 'is_string'));
            }
        }
        throw new CorruptStateException('Bossphase unbekannt: ' . $current);
    }

    /** @return list<int> */
    private static function livingAllies(BattleState $s, Participant $me): array
    {
        $out = [];
        foreach ($s->participants as $slot => $p) {
            if ($p->team === $me->team && !$p->defeated) {
                $out[] = $slot;
            }
        }
        return $out;
    }

    /** @return array<string, mixed> */
    private static function spell(BattleState $s, string $key): array
    {
        $spells = $s->snapshot['spells'] ?? null;
        $spell = is_array($spells) ? ($spells[$key] ?? null) : null;
        if (!is_array($spell)) {
            throw new CorruptStateException('Karte nicht im Snapshot: ' . $key);
        }
        return $spell;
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

    /**
     * @param array<string, mixed> $spell
     * @return array{0: int, 1: int} [Essenz, Mana]
     */
    private static function cost(array $spell): array
    {
        $c = is_array($spell['cost'] ?? null) ? $spell['cost'] : [];
        return [is_int($c['essence'] ?? null) ? $c['essence'] : 0, is_int($c['mana'] ?? null) ? $c['mana'] : 0];
    }

    /** @param array<string, mixed> $spell */
    private static function hasTag(array $spell, string $tag): bool
    {
        return is_array($spell['tags'] ?? null) && in_array($tag, $spell['tags'], true);
    }

    private static function essenceGain(BattleState $s): int
    {
        $e = $s->snapshot['combat']['essence'] ?? null;
        return is_array($e) && is_int($e['perRound'] ?? null) ? $e['perRound'] : throw new CorruptStateException('essence.perRound fehlt im Snapshot');
    }

    private static function essenceMax(BattleState $s): int
    {
        $e = $s->snapshot['combat']['essence'] ?? null;
        return is_array($e) && is_int($e['max'] ?? null) ? $e['max'] : throw new CorruptStateException('essence.max fehlt im Snapshot');
    }
}
