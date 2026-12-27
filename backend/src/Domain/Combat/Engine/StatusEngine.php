<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

/**
 * Statuseffekte (Definitionen nur aus BattleState::snapshot['statuses']).
 *
 * Regeln (COMBAT_SYSTEM.md, BALANCING.md §8.3, Spec 7.6):
 * - Reihenfolge: Auslöser → Priorität (kleiner zuerst) → Slot → Einfügereihenfolge (`order`, global steigend).
 * - Zu Rundenbeginn ticken DoT/HoT, danach sinken alle Laufzeiten um 1 (COMBAT_SYSTEM.md §3 Schritt 2);
 *   bei 0 läuft der Status ab (`status_expire`), Zeitrunen verursachen dabei Chronosschaden. Fluch tickt zum
 *   Rundenende mit Wert × n (n = n-te Auslösung).
 * - Betäubung zählt Aktionen, nicht Runden: `turns` = Zahl der noch entfallenden Aktionen. Sie wird nur über
 *   skipsAction() verbraucht, läuft also nicht ab, bevor das Ziel handeln wollte, und wird von
 *   Dauerverschiebungen nicht verändert. Danach ist das Ziel für den Rest der Runde und die folgende Runde immun.
 * - on_hit/on_cast-Status sind passive Modifikatoren; EffectEngine liest sie über modifier().
 * - Schleifenschutz: Anwendungen mit Tiefe > maxEffectDepth (2) werden verworfen (Ereignis `status_resist` mit Grund `depth_guard`); eine Betäubung gegen ein immunes Ziel
 *   erzeugt `status_resist` mit Grund `immune`.
 * - Dauerhafte Startstatus von Gegnern (Ruling 14, `startStatuses[].permanent`): Instanz mit `permanent: true` läuft
 *   nie über die Dauer ab und wird von Dauerverschiebungen nicht verändert. Wendet eine andere Quelle denselben Status
 *   an, wird daraus eine gewöhnliche Instanz. Fehlt der Status (Reaktion, Reinigung, Ablauf der Fremdinstanz), setzt
 *   reapplyPermanent() ihn zum nächsten Rundenbeginn neu. Ein Schadensmarker mit Wert 0 tickt ohne Ereignis nicht.
 *   Abklingzeit (Fix-Runde 1 zu Task 13): Verbraucht eine Reaktion den Status (Marker oder Fremdinstanz desselben
 *   Schlüssels), kehrt der Marker erst nach MARKER_REARM_ROUNDS vollen Runden zurück (Verbrauch in Runde R → wieder ab
 *   Beginn von Runde R + 1 + MARKER_REARM_ROUNDS), sonst löste eine 1-Essenz-Karte die Reaktion jede Runde aus.
 *
 * @phpstan-import-type StatusInst from Participant
 */
final class StatusEngine
{
    private const TICK_TRIGGERS = ['round_start', 'round_end'];

    /** Volle Runden ohne dauerhaften Startstatus, nachdem eine Reaktion ihn verbraucht hat. */
    public const MARKER_REARM_ROUNDS = 2;

    /**
     * @throws RuleViolation event_budget
     */
    public static function apply(
        BattleState $s,
        int $targetSlot,
        string $statusKey,
        int $duration,
        int $stacks,
        int $sourceSlot,
        EventLog $log,
        int $depth,
        int $value = 0,
        ?string $school = null,
    ): void {
        // Besiegtes Ziel zuerst: kein `status_resist` (depth_guard) für ein Ziel, das ohnehin nichts mehr erhält.
        $t = self::participant($s, $targetSlot);
        if ($t->defeated) {
            return;
        }
        if ($depth > self::maxDepth($s)) {
            $log->push('status_resist', ['target' => $targetSlot, 'status' => $statusKey, 'reason' => 'depth_guard']);
            return;
        }
        $def = self::def($s, $statusKey);
        if ($def['instant'] === true) {
            throw new \InvalidArgumentException('Sofortstatus ist kein Dauerstatus: ' . $statusKey);
        }
        if (self::kind($def) === 'skip_action' && $t->stunImmune > 0) {
            $log->push('status_resist', ['target' => $targetSlot, 'status' => $statusKey, 'reason' => 'immune']);
            return;
        }
        $duration = max(1, $duration);
        $value = max(0, $value);
        $stacking = is_string($def['stacking'] ?? null) ? $def['stacking'] : 'refresh';
        $cap = str_starts_with($stacking, 'stack:') ? max(1, (int) substr($stacking, 6)) : 1;
        $stacks = min($cap, max(1, $stacks));
        $idx = self::find($t, $statusKey, $school);
        if ($idx === null) {
            $t->statuses[] = [
                'key' => $statusKey, 'turns' => $duration, 'stacks' => $stacks, 'sourceSlot' => $sourceSlot,
                'order' => self::nextOrder($s), 'value' => $value, 'school' => $school, 'ticks' => 0,
            ];
            self::pushAdd($log, $targetSlot, $t->statuses[count($t->statuses) - 1], false);
            return;
        }
        $cur = $t->statuses[$idx];
        if (isset($cur['permanent'])) {
            // Ruling 14: der Wert-0-Marker ist nur ein Reaktionsmarker; fremde Anwendung ersetzt ihn vollständig (kein Stapeln)
            $t->statuses[$idx] = [
                'key' => $statusKey, 'turns' => $duration, 'stacks' => $stacks, 'sourceSlot' => $sourceSlot,
                'order' => self::nextOrder($s), 'value' => $value, 'school' => $cur['school'], 'ticks' => 0,
            ];
            self::pushAdd($log, $targetSlot, $t->statuses[$idx], true);
            return;
        }
        if ($stacking === 'ignore') {
            return;
        }
        if ($stacking === 'max') {
            if ($value < $cur['value']) {
                return;
            }
            $cur['turns'] = $value > $cur['value'] ? $duration : max($cur['turns'], $duration);
            $cur['value'] = $value;
        } elseif ($cap > 1) {
            $cur['stacks'] = min($cap, $cur['stacks'] + $stacks);
            $cur['turns'] = $duration;
            $cur['value'] = max($cur['value'], $value);
        } else { // refresh
            $cur['turns'] = $duration;
            $cur['value'] = $value;
        }
        $cur['sourceSlot'] = $sourceSlot;
        $cur['order'] = self::nextOrder($s);
        $t->statuses[$idx] = $cur;
        self::pushAdd($log, $targetSlot, $cur, true);
    }

    /**
     * Löst alle Status eines Auslösers aus (`round_start` oder `round_end`) in fester Reihenfolge.
     * round_start: Ticks, danach Laufzeiten −1 und Ablauf. round_end: Ticks, danach Betäubungsimmunität −1.
     * $rng ist für künftige Zufallseffekte reserviert; die M3-Status ticken deterministisch.
     */
    public static function trigger(BattleState $s, string $trigger, EventLog $log, Rng $rng): void
    {
        if (!in_array($trigger, self::TICK_TRIGGERS, true)) {
            throw new \InvalidArgumentException('Auslöser wird nicht getickt: ' . $trigger);
        }
        foreach (self::ordered($s, static fn (array $def): bool => ($def['trigger'] ?? null) === $trigger) as [$slot, $order]) {
            self::tick($s, $slot, $order, $log);
        }
        if ($trigger === 'round_start') {
            foreach (self::ordered($s, static fn (array $def): bool => self::kind($def) !== 'skip_action') as [$slot, $order]) {
                $p = $s->participants[$slot];
                $idx = self::indexByOrder($p, $order);
                if ($idx === null || $p->defeated || isset($p->statuses[$idx]['permanent'])) {
                    continue;
                }
                $p->statuses[$idx]['turns']--;
                if ($p->statuses[$idx]['turns'] <= 0) {
                    self::expire($s, $slot, $idx, 'duration', $log);
                }
            }
        } else {
            foreach ($s->participants as $p) {
                $p->stunImmune = max(0, $p->stunImmune - 1);
            }
        }
    }

    /**
     * Prüft vor der Aktion eines Teilnehmers, ob sie wegen Betäubung entfällt (für die Rundenauflösung).
     * Verbraucht dabei eine Betäubungsladung; die letzte Ladung entfernt den Status und gibt Immunität.
     */
    public static function skipsAction(BattleState $s, int $slot, EventLog $log): bool
    {
        $p = self::participant($s, $slot);
        foreach ($p->statuses as $idx => $inst) {
            $def = self::def($s, $inst['key']);
            if (self::kind($def) !== 'skip_action') {
                continue;
            }
            $log->push('status_tick', ['target' => $slot, 'key' => $inst['key'], 'effect' => 'skip_action']);
            $p->statuses[$idx]['turns']--;
            if ($p->statuses[$idx]['turns'] <= 0) {
                $rule = is_array($def['rule'] ?? null) ? $def['rule'] : [];
                $immunity = is_int($rule['immunityRounds'] ?? null) ? $rule['immunityRounds'] : 1;
                array_splice($p->statuses, $idx, 1);
                // +1: der Rest der laufenden Runde zählt nicht als die eine Immunitätsrunde
                $p->stunImmune = $immunity + 1;
                $log->push('status_expire', ['target' => $slot, 'key' => $inst['key'], 'school' => null, 'reason' => 'consumed']);
            }
            return true;
        }
        return false;
    }

    /**
     * Wendet alle Startstatus des Gegners in $slot an (`snapshot.enemies[enemyKey].startStatuses`, beim Kampfstart);
     * dauerhafte erhalten `permanent: true`. Quelle ist der Gegner selbst.
     * @throws CorruptStateException wenn der Gegner nicht im Snapshot steht
     */
    public static function applyStartStatuses(BattleState $s, int $slot, EventLog $log): void
    {
        $p = self::participant($s, $slot);
        $def = $p->enemyKey === null ? null : self::enemyDef($s, $p->enemyKey);
        if ($def === null) {
            throw new CorruptStateException('Gegner nicht im Snapshot: ' . ($p->enemyKey ?? '-'));
        }
        foreach (self::startStatuses($def) as $st) {
            self::applyStart($s, $slot, $st, $log);
        }
    }

    /**
     * Ruling 14: setzt fehlende dauerhafte Startstatus aller lebenden Gegner neu (aufzurufen zu Rundenbeginn nach
     * trigger('round_start'), damit ein im selben Schritt abgelaufener Status sofort zurückkehrt). Vorhandene Instanzen
     * desselben Schlüssels (auch fremde) bleiben unberührt. Teilnehmer ohne Snapshot-Eintrag werden übersprungen.
     * Steht der Status in `markerRearm` mit einer späteren Runde (Verbrauch durch Reaktion), wartet er; danach wird der
     * Eintrag gelöscht.
     */
    public static function reapplyPermanent(BattleState $s, EventLog $log): void
    {
        foreach ($s->participants as $slot => $p) {
            if ($p->defeated || $p->enemyKey === null) {
                continue;
            }
            $def = self::enemyDef($s, $p->enemyKey);
            foreach ($def === null ? [] : self::startStatuses($def) as $st) {
                if (!$st['permanent'] || self::has($p, $st['status'])) {
                    continue;
                }
                if (($p->markerRearm[$st['status']] ?? 0) > $s->round) {
                    continue;
                }
                unset($p->markerRearm[$st['status']]);
                self::applyStart($s, $slot, $st, $log);
            }
        }
    }

    /** Initiative = Grundwert + Σ Initiative-Status (Verlangsamung, Unterkühlt: negativ). */
    public static function initiative(BattleState $s, int $slot): int
    {
        $p = self::participant($s, $slot);
        return $p->initiative + self::modifier($s, $p, 'initiative');
    }

    /**
     * Summe der Werte aller Status einer Regelart (mit Vorzeichen `rule.sign`, Standard +1).
     * Mit $damageSchool nur Status, deren Schulwähler passt: "all" (jede Schadensschule einschließlich `neutral`),
     * "elemental" (nur die acht Schulen des Kreises `combat.circle.ring`, nicht `neutral`; Ruling 9, M3-C Task 6)
     * oder genau die Schule. Schaden ohne Schule (null) wird von schulgebundenen Arten (resistance,
     * school_damage_taken_pct) nicht berührt.
     */
    public static function modifier(BattleState $s, Participant $p, string $kind, ?string $damageSchool = null): int
    {
        $schoolBound = in_array($kind, ['resistance', 'school_damage_taken_pct'], true);
        if ($schoolBound && $damageSchool === null) {
            return 0;
        }
        $sum = 0;
        foreach ($p->statuses as $inst) {
            $def = self::def($s, $inst['key']);
            if (self::kind($def) !== $kind) {
                continue;
            }
            if ($schoolBound && !self::schoolMatches($s, $inst['school'], (string) $damageSchool)) {
                continue;
            }
            $rule = is_array($def['rule'] ?? null) ? $def['rule'] : [];
            $sign = ($rule['sign'] ?? 1) === -1 ? -1 : 1;
            $sum += $sign * $inst['value'];
        }
        return $sum;
    }

    /** Schulwähler eines Status (null, "all", "elemental" oder eine Schule) gegen die Schadensschule. */
    private static function schoolMatches(BattleState $s, ?string $selector, string $damageSchool): bool
    {
        return match ($selector) {
            null, 'all', $damageSchool => true,
            'elemental' => in_array($damageSchool, self::elementalSchools($s), true),
            default => false,
        };
    }

    /** @return list<string> die acht Schulen aus `combat.circle.ring` im Snapshot */
    private static function elementalSchools(BattleState $s): array
    {
        $combat = $s->snapshot['combat'] ?? null;
        $ring = is_array($combat) && is_array($combat['circle'] ?? null) ? ($combat['circle']['ring'] ?? null) : null;
        if (!is_array($ring) || !array_is_list($ring)) {
            throw new CorruptStateException('circle.ring fehlt im Snapshot');
        }
        return array_values(array_filter($ring, 'is_string'));
    }

    /**
     * Entfernt bis zu $count Status einer Seite (`buff`/`debuff`), die zuletzt erhaltenen zuerst (Reinigung, Arkane Finsternis).
     * @return list<string> entfernte Schlüssel in Entfernungsreihenfolge
     */
    public static function remove(BattleState $s, int $slot, string $side, int $count, string $reason, EventLog $log): array
    {
        $p = self::participant($s, $slot);
        $candidates = [];
        foreach ($p->statuses as $inst) {
            if ((self::def($s, $inst['key'])['side'] ?? null) === $side) {
                $candidates[] = $inst['order'];
            }
        }
        rsort($candidates);
        $removed = [];
        foreach (array_slice($candidates, 0, max(0, $count)) as $order) {
            $idx = self::indexByOrder($p, $order);
            if ($idx === null) {
                continue;
            }
            $inst = $p->statuses[$idx];
            array_splice($p->statuses, $idx, 1);
            $removed[] = $inst['key'];
            $log->push('status_expire', ['target' => $slot, 'key' => $inst['key'], 'school' => $inst['school'], 'reason' => $reason]);
        }
        return $removed;
    }

    /**
     * Verschiebt die Laufzeit aller Status einer Seite um $delta (Baustein modify_duration, Raumzeitbruch).
     * Betäubung bleibt unberührt (zählt Aktionen). Laufzeit ≤ 0 → Ablauf wie zu Rundenbeginn.
     * Ein einziges Ereignis `status_tick` {effect: modify_duration} fasst die Änderung zusammen.
     */
    public static function modifyDuration(BattleState $s, int $slot, string $side, int $delta, EventLog $log): void
    {
        $p = self::participant($s, $slot);
        if ($p->defeated || $delta === 0) {
            return;
        }
        $changed = [];
        $expired = [];
        foreach ($p->statuses as $idx => $inst) {
            $def = self::def($s, $inst['key']);
            if (($def['side'] ?? null) !== $side || self::kind($def) === 'skip_action' || isset($inst['permanent'])) {
                continue;
            }
            $p->statuses[$idx]['turns'] = max(0, $inst['turns'] + $delta);
            $changed[] = ['key' => $inst['key'], 'turns' => $p->statuses[$idx]['turns']];
            if ($p->statuses[$idx]['turns'] === 0) {
                $expired[] = $inst['order'];
            }
        }
        if ($changed === []) {
            return;
        }
        $log->push('status_tick', ['target' => $slot, 'effect' => 'modify_duration', 'side' => $side, 'delta' => $delta, 'statuses' => $changed]);
        foreach ($expired as $order) {
            $idx = self::indexByOrder($p, $order);
            if ($idx !== null) {
                self::expire($s, $slot, $idx, 'duration', $log);
            }
        }
    }

    /**
     * Entfernt eine Statusinstanz ohne Ereignis (Verbrauch durch eine Reaktion).
     * @return StatusInst|null
     */
    public static function consume(BattleState $s, int $slot, string $key): ?array
    {
        $p = self::participant($s, $slot);
        $idx = self::find($p, $key, null, true);
        if ($idx === null) {
            return null;
        }
        $inst = $p->statuses[$idx];
        array_splice($p->statuses, $idx, 1);
        return $inst;
    }

    /**
     * Eine Reaktion hat $key am Teilnehmer in $slot verbraucht: ist $key ein dauerhafter Startstatus dieses Gegners,
     * beginnt die Abklingzeit (MARKER_REARM_ROUNDS volle Runden).
     */
    public static function markerConsumed(BattleState $s, int $slot, string $key): void
    {
        $p = self::participant($s, $slot);
        $def = $p->enemyKey === null ? null : self::enemyDef($s, $p->enemyKey);
        foreach ($def === null ? [] : self::startStatuses($def) as $st) {
            if ($st['permanent'] && $st['status'] === $key) {
                $p->markerRearm[$key] = $s->round + 1 + self::MARKER_REARM_ROUNDS;
                return;
            }
        }
    }

    public static function has(Participant $p, string $key): bool
    {
        return self::find($p, $key, null, true) !== null;
    }

    /** @return array<string, mixed> Statusdefinition aus dem Snapshot */
    public static function def(BattleState $s, string $key): array
    {
        $statuses = $s->snapshot['statuses'] ?? null;
        $def = is_array($statuses) ? ($statuses[$key] ?? null) : null;
        if (!is_array($def)) {
            throw new CorruptStateException('Status nicht im Snapshot: ' . $key);
        }
        return $def;
    }

    /** @return array<string, mixed>|null Gegnerdaten aus `snapshot.enemies` */
    public static function enemyDef(BattleState $s, string $enemyKey): ?array
    {
        $enemies = $s->snapshot['enemies'] ?? null;
        $def = is_array($enemies) ? ($enemies[$enemyKey] ?? null) : null;
        return is_array($def) ? $def : null;
    }

    public static function participant(BattleState $s, int $slot): Participant
    {
        return $s->participants[$slot] ?? throw new RuleViolation('invalid_target');
    }

    // ---------------------------------------------------------------------------------------------

    private static function tick(BattleState $s, int $slot, int $order, EventLog $log): void
    {
        $p = $s->participants[$slot];
        $idx = self::indexByOrder($p, $order);
        if ($idx === null || $p->defeated) {
            return;
        }
        $inst = $p->statuses[$idx];
        $def = self::def($s, $inst['key']);
        $kind = self::kind($def);
        $tickSchool = is_string($def['tickSchool'] ?? null) ? $def['tickSchool'] : null;
        $base = ['key' => $inst['key']];
        switch ($kind) {
            case 'dot':
                if ($inst['value'] * $inst['stacks'] === 0) {
                    break; // Marker ohne Schaden (dauerhafter Startstatus, Ruling 14)
                }
                $p->statuses[$idx]['ticks']++;
                EffectEngine::applyDamage($s, $inst['sourceSlot'], $slot, $inst['value'] * $inst['stacks'], $tickSchool, $log, 'status_tick', $base);
                break;
            case 'dot_escalating':
                $n = ++$p->statuses[$idx]['ticks'];
                EffectEngine::applyDamage($s, $inst['sourceSlot'], $slot, $inst['value'] * $n, $tickSchool, $log, 'status_tick', $base);
                break;
            case 'hot':
                $p->statuses[$idx]['ticks']++;
                EffectEngine::applyHeal($s, $inst['sourceSlot'], $slot, $inst['value'], $log, 'status_tick', $base);
                break;
            default:
                break; // passive Modifikatoren ticken nicht
        }
    }

    /** Lässt die Instanz $idx ablaufen; Zeitrunen (delayed_damage) verursachen dabei Schaden ihrer tickSchool. */
    private static function expire(BattleState $s, int $slot, int $idx, string $reason, EventLog $log): void
    {
        $p = $s->participants[$slot];
        $inst = $p->statuses[$idx];
        array_splice($p->statuses, $idx, 1);
        $def = self::def($s, $inst['key']);
        if (self::kind($def) === 'delayed_damage' && !$p->defeated) {
            $school = is_string($def['tickSchool'] ?? null) ? $def['tickSchool'] : null;
            $amount = EffectEngine::schoolDamage($s, $inst['sourceSlot'], $slot, $inst['value'], $school);
            EffectEngine::applyDamage($s, $inst['sourceSlot'], $slot, $amount, $school, $log, 'status_tick', ['key' => $inst['key']]);
        }
        $log->push('status_expire', ['target' => $slot, 'key' => $inst['key'], 'school' => $inst['school'], 'reason' => $reason]);
    }

    /**
     * Statusinstanzen aller Teilnehmer, die $filter erfüllen, sortiert nach Priorität → Slot → Einfügung.
     * @param callable(array<string, mixed>): bool $filter
     * @return list<array{int, int}> [slot, order]
     */
    private static function ordered(BattleState $s, callable $filter): array
    {
        $rows = [];
        foreach ($s->participants as $slot => $p) {
            foreach ($p->statuses as $inst) {
                $def = self::def($s, $inst['key']);
                if ($filter($def)) {
                    $rows[] = [is_int($def['priority'] ?? null) ? $def['priority'] : 0, $slot, $inst['order']];
                }
            }
        }
        usort($rows, static fn (array $a, array $b): int => $a <=> $b);
        return array_map(static fn (array $r): array => [$r[1], $r[2]], $rows);
    }

    /**
     * @param array<string, mixed> $enemy
     * @return list<array{status: string, duration: int, value: int, stacks: int, permanent: bool}>
     */
    private static function startStatuses(array $enemy): array
    {
        $out = [];
        foreach (is_array($enemy['startStatuses'] ?? null) ? $enemy['startStatuses'] : [] as $st) {
            if (!is_array($st) || !is_string($st['status'] ?? null)) {
                throw new CorruptStateException('Startstatus ungültig');
            }
            $out[] = [
                'status' => $st['status'],
                'duration' => is_int($st['duration'] ?? null) ? $st['duration'] : 1,
                'value' => is_int($st['value'] ?? null) ? $st['value'] : 0,
                'stacks' => is_int($st['stacks'] ?? null) ? $st['stacks'] : 1,
                'permanent' => ($st['permanent'] ?? false) === true,
            ];
        }
        return $out;
    }

    /** @param array{status: string, duration: int, value: int, stacks: int, permanent: bool} $st */
    private static function applyStart(BattleState $s, int $slot, array $st, EventLog $log): void
    {
        self::apply($s, $slot, $st['status'], $st['duration'], $st['stacks'], $slot, $log, 0, $st['value']);
        $p = $s->participants[$slot];
        $idx = self::find($p, $st['status'], null);
        if ($st['permanent'] && $idx !== null) {
            $p->statuses[$idx]['permanent'] = true;
        }
    }

    /** @param array<string, mixed> $def */
    private static function kind(array $def): string
    {
        $rule = $def['rule'] ?? null;
        return is_array($rule) && is_string($rule['kind'] ?? null) ? $rule['kind'] : '';
    }

    private static function maxDepth(BattleState $s): int
    {
        $combat = $s->snapshot['combat'] ?? null;
        return is_array($combat) && is_int($combat['maxEffectDepth'] ?? null) ? $combat['maxEffectDepth'] : 2;
    }

    /** Index der Instanz mit gleichem Schlüssel (und bei schulgebundenen Status gleicher Schule). */
    private static function find(Participant $p, string $key, ?string $school, bool $anySchool = false): ?int
    {
        foreach ($p->statuses as $idx => $inst) {
            if ($inst['key'] === $key && ($anySchool || $inst['school'] === $school)) {
                return $idx;
            }
        }
        return null;
    }

    private static function indexByOrder(Participant $p, int $order): ?int
    {
        foreach ($p->statuses as $idx => $inst) {
            if ($inst['order'] === $order) {
                return $idx;
            }
        }
        return null;
    }

    private static function nextOrder(BattleState $s): int
    {
        $max = -1;
        foreach ($s->participants as $p) {
            foreach ($p->statuses as $inst) {
                $max = max($max, $inst['order']);
            }
        }
        return $max + 1;
    }

    /** @param StatusInst $inst */
    private static function pushAdd(EventLog $log, int $target, array $inst, bool $refreshed): void
    {
        $log->push('status_add', [
            'target' => $target, 'key' => $inst['key'], 'turns' => $inst['turns'], 'stacks' => $inst['stacks'],
            'value' => $inst['value'], 'school' => $inst['school'], 'source' => $inst['sourceSlot'], 'refreshed' => $refreshed,
        ]);
    }
}
