<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

/**
 * Rundenablauf (Spec 7.2/7.3, COMBAT_SYSTEM.md §3). Regeln nur aus dem Snapshot, Zufall nur aus $rng.
 *
 * openRound (NEXT_ROUND|INIT → ROUND_START → DRAW_CARDS → SELECT_ACTION):
 *  1. Runde +1, Ereignis `round_start`, Tauschzähler der Runde zurück.
 *  2. Status mit Auslöser Rundenbeginn ticken, Laufzeiten −1 (StatusEngine::trigger), danach dauerhafte Startstatus
 *     erneuern (reapplyPermanent, Ruling 14), Bossübergang prüfen, Bossrunde (Schildschule, Ankündigung Urteil).
 *  3. Essenz +perRound (gedeckelt) für alle Lebenden.
 *  4. DRAW_CARDS: Hand bis handSize auffüllen; `mercy_draw`, wenn danach keine Handkarte bezahlbar ist.
 *  5. SELECT_ACTION. Ist schon eine Seite vollständig gefallen (Statusschaden), wird die Runde sofort ohne Aktionen
 *     aufgelöst (alle Phasen werden regulär durchlaufen).
 *
 * resolve (SELECT_ACTION → RESOLVE_ACTIONS → APPLY_END_ROUND_EFFECTS → CHECK_RESULT → VICTORY|DEFEAT|NEXT_ROUND):
 *  1. Aktionswahl der Gegner gegen den Zustand vor jeder Auflösung (gleichwertig mit der Wahl zum Rundenbeginn; die KI
 *     sieht die Spieleraktion nicht): fälliges Urteil des Bosses, sonst Lehrskript (Tutorialpuppe, genau einmal je
 *     Runde, auch betäubt), sonst EnemyAi. Ankündigungen als Ereignis `announce`.
 *  2. Reihenfolge: Initiative (Grundwert + Initiative-Status) + Kartentempo (`combat.initiative.speed`), absteigend;
 *     Gleichstand per Seed (nur gleichrangige Gruppen werden gemischt).
 *  3. Jede Aktion gegen den dann aktuellen Zustand: Besiegte handeln nicht; ist eine Seite vollständig gefallen,
 *     entfallen die übrigen Aktionen; Betäubung lässt die Aktion entfallen (Karte bleibt auf der Hand); Karte nicht mehr
 *     auf der Hand oder nicht mehr bezahlbar → `miss` mit Grund, keine Kosten. Sonst Kosten zahlen, Karte auf die Ablage,
 *     EffectEngine::cast (besiegtes Ziel → Zielwechsel bzw. Verpuffen). Nach jeder Aktion BossRules::check.
 *  4. Wer in dieser Runde nicht gewirkt hat, verliert seine Resonanzkette.
 *  5. APPLY_END_ROUND_EFFECTS: Status mit Auslöser Rundenende (Fluch), Bossübergang, Regeneration durch Kristalle.
 *  6. CHECK_RESULT prüft zuerst die Spielerseite: ist sie gefallen, ist das Ergebnis `defeat`, auch wenn alle Gegner
 *     gefallen sind; sonst `victory`, wenn alle Gegner gefallen sind; sonst nächste Runde.
 *
 * Ereignisbudget: je Rundenbeginn, je Aktion und je Rundenende höchstens maxEventsPerAction (EventLog::beginAction).
 *
 * @phpstan-type Action array{action: string, card?: string, target?: int|null, mechanic?: string, announced?: string}
 */
final class RoundResolver
{
    public const PLAYER_TEAM = 'player';
    public const ENEMY_TEAM = 'enemy';

    public static function openRound(BattleState $s, Rng $rng, EventLog $log): void
    {
        self::go($s, Phase::ROUND_START);
        $s->round++;
        $log->setRound($s->round);
        $log->beginAction();
        $log->push('round_start', ['round' => $s->round]);
        foreach ($s->participants as $p) {
            $p->exchangesRound = 0;
        }
        StatusEngine::trigger($s, 'round_start', $log, $rng);
        StatusEngine::reapplyPermanent($s, $log);
        BossRules::check($s, $rng, $log);
        BossRules::roundStart($s, $rng, $log);
        $max = self::essenceMax($s);
        $gain = self::essence($s, 'perRound');
        foreach ($s->participants as $slot => $p) {
            $new = min($max, $p->essence + $gain);
            if ($p->defeated || $new === $p->essence) {
                continue;
            }
            $log->push('essence_gain', ['slot' => $slot, 'amount' => $new - $p->essence, 'essence' => $new]);
            $p->essence = $new;
        }

        self::go($s, Phase::DRAW_CARDS);
        $log->beginAction();
        $decided = self::decided($s) !== null;
        if (!$decided) {
            $handSize = self::config($s, 'handSize');
            foreach ($s->participants as $slot => $p) {
                if (!$p->defeated) {
                    EffectEngine::drawCards($s, $slot, $handSize, $rng, $log);
                    self::mercyDraw($s, $p, $handSize, $log);
                }
            }
        }
        self::go($s, Phase::SELECT_ACTION);
        if ($decided) {
            self::resolve($s, [], $rng, $log);
        }
    }

    /**
     * Löst die laufende Runde auf. $actions je Slot; fehlende Spieleraktionen gelten als `pass`, fehlende Gegneraktionen
     * wählt die KI (eine übergebene Gegneraktion ersetzt die KI-Wahl – Testhaken).
     * @param array<int, Action> $actions
     */
    public static function resolve(BattleState $s, array $actions, Rng $rng, EventLog $log): void
    {
        self::go($s, Phase::RESOLVE_ACTIONS);
        $log->beginAction();
        $chosen = [];
        foreach ($s->participants as $slot => $p) {
            if ($p->defeated) {
                // angekündigter Schlag eines bereits gefallenen Wirkers verfällt sichtbar
                $memo = $s->ai[$slot] ?? null;
                if (is_array($memo) && is_string($memo['spell'] ?? null) && is_int($memo['round'] ?? null) && $memo['round'] >= $s->round) {
                    unset($s->ai[$slot]);
                    $log->push('announce_cancel', ['source' => $slot, 'spell' => $memo['spell'], 'reason' => 'source_defeated']);
                }
                continue;
            }
            $chosen[$slot] = $actions[$slot] ?? ($p->team === self::PLAYER_TEAM ? ['action' => 'pass'] : self::enemyChoice($s, $slot, $rng, $log));
        }

        $cast = [];
        foreach (self::order($s, $chosen, $rng) as $slot) {
            $log->beginAction();
            $p = $s->participants[$slot];
            if (self::decided($s) !== null) {
                continue;
            }
            if ($p->defeated) {
                self::cancelAnnounced($chosen[$slot] ?? null, $slot, 'source_defeated', $log);
                continue;
            }
            if (StatusEngine::skipsAction($s, $slot, $log)) {
                self::cancelAnnounced($chosen[$slot] ?? null, $slot, 'stunned', $log);
                continue;
            }
            $a = $chosen[$slot];
            if ($a['action'] !== 'cast') {
                continue;
            }
            if (self::perform($s, $slot, $a, $rng, $log)) {
                $cast[$slot] = true;
            }
            BossRules::check($s, $rng, $log);
        }
        foreach ($s->participants as $slot => $p) {
            if (!isset($cast[$slot])) {
                EffectEngine::resetResonance($p);
            }
        }

        self::go($s, Phase::APPLY_END_ROUND_EFFECTS);
        $log->beginAction();
        StatusEngine::trigger($s, 'round_end', $log, $rng);
        BossRules::check($s, $rng, $log);
        BossRules::roundEnd($s, $log);

        self::go($s, Phase::CHECK_RESULT);
        $result = self::decided($s);
        if ($result !== null) {
            self::go($s, $result === 'defeat' ? Phase::DEFEAT : Phase::VICTORY);
            $log->push('result', ['result' => $result, 'round' => $s->round]);
            return;
        }
        self::go($s, Phase::NEXT_ROUND);
        self::openRound($s, $rng, $log);
    }

    /** Ergebnis, sobald eine Seite vollständig gefallen ist; die Spielerseite zuerst (beide gefallen → defeat). */
    public static function decided(BattleState $s): ?string
    {
        $alive = [self::PLAYER_TEAM => false, self::ENEMY_TEAM => false];
        foreach ($s->participants as $p) {
            if (!$p->defeated) {
                $alive[$p->team === self::PLAYER_TEAM ? self::PLAYER_TEAM : self::ENEMY_TEAM] = true;
            }
        }
        if (!$alive[self::PLAYER_TEAM]) {
            return 'defeat';
        }
        return $alive[self::ENEMY_TEAM] ? null : 'victory';
    }

    /**
     * Gegner-Teilnehmer aus `snapshot.enemies[key]`: Deck aus `deck` (per Seed gemischt) bzw. `tutorialDeck` in fester
     * Reihenfolge, leere Hand (gezogen wird zum Rundenbeginn bzw. bei der Beschwörung), Startessenz aus combat.json.
     * Karten-IDs fortlaufend nach der höchsten vergebenen.
     * @param array<string, mixed> $e
     */
    public static function enemyParticipant(BattleState $s, int $slot, string $key, array $e, string $kind, bool $tutorialDeck, Rng $rng): Participant
    {
        $deckKeys = $tutorialDeck && is_array($e['tutorialDeck'] ?? null) ? $e['tutorialDeck'] : ($e['deck'] ?? null);
        if (!is_array($deckKeys)) {
            throw new CorruptStateException('Gegnerdeck fehlt: ' . $key);
        }
        $cards = self::cards($s, array_values(array_filter($deckKeys, 'is_string')));
        if (!$tutorialDeck) {
            $cards = $rng->shuffle($cards);
        }
        $int = static fn (string $k): int => is_int($e[$k] ?? null) ? $e[$k] : throw new CorruptStateException('Gegnerfeld fehlt: ' . $k);
        $str = static fn (string $k): string => is_string($e[$k] ?? null) ? $e[$k] : throw new CorruptStateException('Gegnerfeld fehlt: ' . $k);
        $p = new Participant(
            $slot, self::ENEMY_TEAM, $kind, null, $key, $str('name'), $str('school'), $int('level'),
            $int('hp'), $int('hp'), $int('mana'), $int('mana'), self::essence($s, 'start'), $int('initiative'),
        );
        $p->deck = $cards;
        return $p;
    }

    /**
     * Karteninstanzen für Zauberschlüssel, IDs ab der höchsten im Zustand vergebenen Nummer + 1.
     * @param list<string> $spells
     * @return list<array{id: string, spell: string}>
     */
    public static function cards(BattleState $s, array $spells): array
    {
        $next = 0;
        foreach ($s->participants as $p) {
            foreach ($p->allCards() as $c) {
                $next = max($next, (int) substr($c['id'], 2) + 1);
            }
        }
        $out = [];
        foreach ($spells as $spell) {
            if (!is_array($s->snapshot['spells'][$spell] ?? null)) {
                throw new CorruptStateException('Karte ohne Zauber im Snapshot: ' . $spell);
            }
            $out[] = ['id' => 'c-' . $next++, 'spell' => $spell];
        }
        return $out;
    }

    /** Ganzzahlige Kampfkonstante aus `snapshot.combat`. */
    public static function config(BattleState $s, string $key): int
    {
        $v = $s->snapshot['combat'][$key] ?? null;
        return is_int($v) ? $v : throw new CorruptStateException('Kampfkonstante fehlt: ' . $key);
    }

    /** @return array<string, mixed> Zauberdefinition aus dem Snapshot */
    public static function spell(BattleState $s, string $key): array
    {
        $def = $s->snapshot['spells'][$key] ?? null;
        if (!is_array($def)) {
            throw new CorruptStateException('Zauber nicht im Snapshot: ' . $key);
        }
        /** @var array<string, mixed> $def */
        return $def;
    }

    /**
     * @param array<string, mixed> $spell
     * @return array{0: int, 1: int} Essenz- und Manakosten
     */
    public static function cost(array $spell): array
    {
        $c = is_array($spell['cost'] ?? null) ? $spell['cost'] : [];
        return [is_int($c['essence'] ?? null) ? $c['essence'] : 0, is_int($c['mana'] ?? null) ? $c['mana'] : 0];
    }

    public static function essence(BattleState $s, string $key): int
    {
        $e = $s->snapshot['combat']['essence'] ?? null;
        return is_array($e) && is_int($e[$key] ?? null) ? $e[$key] : throw new CorruptStateException('essence.' . $key . ' fehlt');
    }

    public static function essenceMax(BattleState $s): int
    {
        return self::essence($s, 'max');
    }

    // ---------------------------------------------------------------------------------------------

    /** @return Action */
    private static function enemyChoice(BattleState $s, int $slot, Rng $rng, EventLog $log): array
    {
        if (BossRules::isBoss($s, $slot)) {
            $judgement = BossRules::takeJudgement($s);
            if ($judgement !== null) {
                return ['action' => 'cast', 'mechanic' => $judgement, 'announced' => $judgement];
            }
        }
        $p = $s->participants[$slot];
        $memo = $s->ai[$slot] ?? null;
        $dueCard = is_array($memo) && ($memo['round'] ?? null) === $s->round && is_string($memo['spell'] ?? null) ? ($memo['card'] ?? null) : null;
        $dueSpell = $dueCard !== null && is_array($memo) ? $memo['spell'] : null;
        $choice = $s->kind === 'tutorial' && $p->enemyKey === 'training_dummy'
            ? TutorialScript::choose($s, $slot, $rng)
            : EnemyAi::choose($s, $slot, $rng);
        if (isset($choice['cancel'])) {
            $log->push('announce_cancel', ['source' => $slot, 'spell' => $choice['cancel']['spell'], 'reason' => 'not_castable']);
        }
        if (isset($choice['announce'])) {
            $log->push('announce', [
                'actor' => $slot, 'spell' => $choice['announce']['spell'], 'round' => $choice['announce']['round'],
                'inRounds' => $choice['announce']['round'] - $s->round,
            ]);
        }
        $out = ['action' => $choice['action']];
        if (isset($choice['card'])) {
            $out['card'] = $choice['card'];
        }
        if (isset($choice['target'])) {
            $out['target'] = $choice['target'];
        }
        if ($dueSpell !== null && is_string($dueSpell) && isset($choice['card']) && $choice['card'] === $dueCard) {
            $out['announced'] = $dueSpell;
        }
        return $out;
    }

    /**
     * Initiative-Reihenfolge der gewählten Aktionen; Gleichstände per Seed gemischt.
     * @param array<int, Action> $chosen
     * @return list<int>
     */
    private static function order(BattleState $s, array $chosen, Rng $rng): array
    {
        $rows = [];
        foreach ($chosen as $slot => $a) {
            $rows[] = [StatusEngine::initiative($s, $slot) + self::speedBonus($s, $slot, $a), $slot];
        }
        usort($rows, static fn (array $x, array $y): int => [$y[0], $x[1]] <=> [$x[0], $y[1]]);
        $out = [];
        for ($i = 0, $n = count($rows); $i < $n;) {
            $group = [];
            for ($j = $i; $j < $n && $rows[$j][0] === $rows[$i][0]; $j++) {
                $group[] = $rows[$j][1];
            }
            array_push($out, ...(count($group) > 1 ? $rng->shuffle($group) : $group));
            $i = $j;
        }
        return $out;
    }

    /** @param Action $a */
    private static function speedBonus(BattleState $s, int $slot, array $a): int
    {
        $speed = 'normal';
        if ($a['action'] === 'cast') {
            $key = $a['mechanic'] ?? null;
            if ($key === null && isset($a['card'])) {
                foreach ($s->participants[$slot]->hand as $c) {
                    if ($c['id'] === $a['card']) {
                        $key = $c['spell'];
                    }
                }
            }
            if ($key !== null) {
                $sp = self::spell($s, $key)['speed'] ?? null;
                $speed = is_string($sp) ? $sp : 'normal';
            }
        }
        $table = $s->snapshot['combat']['initiative']['speed'] ?? null;
        $v = is_array($table) ? ($table[$speed] ?? null) : null;
        return is_int($v) ? $v : throw new CorruptStateException('initiative.speed.' . $speed . ' fehlt');
    }

    /**
     * Führt einen Zauber aus (Karte oder Bossmechanik). Prüft Karte und Kosten gegen den aktuellen Zustand.
     * @param Action $a
     * @return bool true, wenn gewirkt wurde
     */
    private static function perform(BattleState $s, int $slot, array $a, Rng $rng, EventLog $log): bool
    {
        $p = $s->participants[$slot];
        $target = $a['target'] ?? null;
        if (isset($a['mechanic'])) {
            EffectEngine::cast($s, $slot, self::spell($s, $a['mechanic']), $target, $rng, $log);
            return true;
        }
        $idx = null;
        foreach ($p->hand as $i => $c) {
            if ($c['id'] === ($a['card'] ?? null)) {
                $idx = $i;
            }
        }
        if ($idx === null) {
            $log->push('miss', ['actor' => $slot, 'target' => null, 'reason' => 'invalid_card']);
            return false;
        }
        $card = $p->hand[$idx];
        $spell = self::spell($s, $card['spell']);
        [$essence, $mana] = self::cost($spell);
        if ($essence > $p->essence || $mana > $p->mana) {
            $log->push('miss', ['actor' => $slot, 'target' => null, 'reason' => $essence > $p->essence ? 'insufficient_essence' : 'insufficient_mana']);
            return false;
        }
        $p->essence -= $essence;
        $p->mana -= $mana;
        array_splice($p->hand, $idx, 1);
        $p->discard[] = $card;
        EffectEngine::cast($s, $slot, $spell, $target, $rng, $log, $essence);
        return true;
    }

    /**
     * Schutz vor toter Hand (Spec 14.2): ist keine Handkarte bezahlbar, wird die erste bezahlbare Karte aus dem
     * Ziehstapel gezogen; die teuerste Handkarte (bei Gleichstand die vorderste) kommt dafür unter den Stapel
     * (ressourcenneutral, Handgröße bleibt). Ist die Hand nicht voll, wird nur gezogen.
     */
    private static function mercyDraw(BattleState $s, Participant $p, int $handSize, EventLog $log): void
    {
        $playable = static function (array $c) use ($s, $p): bool {
            [$e, $m] = self::cost(self::spell($s, $c['spell']));
            return $e <= $p->essence && $m <= $p->mana;
        };
        foreach ($p->hand as $c) {
            if ($playable($c)) {
                return;
            }
        }
        foreach ($p->deck as $di => $c) {
            if (!$playable($c)) {
                continue;
            }
            array_splice($p->deck, $di, 1);
            if (count($p->hand) >= $handSize && $p->hand !== []) {
                $worst = 0;
                foreach ($p->hand as $hi => $h) {
                    if (self::cost(self::spell($s, $h['spell']))[0] > self::cost(self::spell($s, $p->hand[$worst]['spell']))[0]) {
                        $worst = $hi;
                    }
                }
                $p->deck[] = $p->hand[$worst];
                array_splice($p->hand, $worst, 1);
            }
            $p->hand[] = $c;
            $log->push('mercy_draw', ['slot' => $p->slot]);
            return;
        }
    }

    /**
     * Ereignis `announce_cancel`, wenn die entfallende Aktion ein angekündigter Schlag war.
     * @param Action|null $action
     * @param 'source_defeated'|'stunned' $reason
     */
    private static function cancelAnnounced(?array $action, int $slot, string $reason, EventLog $log): void
    {
        if ($action !== null && isset($action['announced'])) {
            $log->push('announce_cancel', ['source' => $slot, 'spell' => $action['announced'], 'reason' => $reason]);
        }
    }

    private static function go(BattleState $s, Phase $to): void
    {
        Phase::assertTransition($s->phase, $to);
        $s->phase = $to;
    }
}
