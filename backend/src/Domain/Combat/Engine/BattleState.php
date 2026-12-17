<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

/**
 * Serialisierbarer, veränderlicher Kampfzustand (wird als JSON in combat_sessions gespeichert).
 * `snapshot` friert beim Start die vollständigen Definitionen aller vorkommenden Zauber (inkl. Effekt-Zielen),
 * Fähigkeiten und Status ein; der laufende Kampf rechnet nie mit später geänderten Inhalten.
 */
final class BattleState
{
    /** Kampfarten (combat_sessions.kind). */
    public const KINDS = ['pve', 'tutorial', 'boss'];

    /**
     * Geheimer Kampf-Seed (Hex). Absichtlich nicht Teil von toArray/fromArray: er liegt verschlüsselt in
     * `combat_sessions.seed_enc` und wird nach dem Laden gesetzt (CombatEngine braucht ihn für act/exchange/timeout).
     */
    public ?string $seedHex = null;

    /**
     * @param array<int, Participant> $participants nach Slot
     * @param array<string, mixed> $snapshot
     * @param array<string, mixed>|null $boss
     * @param array<string, mixed>|null $tutorial
     * @param array<int, mixed> $ai verdecktes Gedächtnis der Gegner-KI je Slot (z. B. angekündigter Schlag), nie an den Client
     * @param int $animationGraceMs Abspielzugabe der zuletzt geöffneten Runde (aus deren Ereignissen geschätzt, gedeckelt)
     */
    public function __construct(
        public string $kind,
        public int $round,
        public Phase $phase,
        public int $version,
        public int $rngCursor,
        public int $seq,
        public array $participants,
        public array $snapshot,
        public ?array $boss = null,
        public int $timeouts = 0,
        public int $roundOpenedAtMs = 0,
        public int $fastActionStreak = 0,
        public ?array $tutorial = null,
        public array $ai = [],
        public int $animationGraceMs = 0,
    ) {
    }

    /** @return array<string, mixed> */
    public function toArray(): array
    {
        $parts = [];
        foreach ($this->participants as $slot => $p) {
            $parts[$slot] = $p->toArray();
        }
        return [
            'kind' => $this->kind, 'round' => $this->round, 'phase' => $this->phase->value,
            'version' => $this->version, 'rngCursor' => $this->rngCursor, 'seq' => $this->seq,
            'participants' => $parts, 'snapshot' => $this->snapshot, 'boss' => $this->boss,
            'timeouts' => $this->timeouts, 'roundOpenedAtMs' => $this->roundOpenedAtMs,
            'fastActionStreak' => $this->fastActionStreak, 'tutorial' => $this->tutorial, 'ai' => $this->ai,
            'animationGraceMs' => $this->animationGraceMs,
        ];
    }

    /**
     * @param array<mixed> $a
     * @throws CorruptStateException bei fehlenden/ungültigen Feldern, falschen Slots, doppelten Karten-IDs, negativen Ressourcen
     */
    public static function fromArray(array $a): self
    {
        $phase = Phase::tryFrom(Fields::str($a, 'phase')) ?? throw new CorruptStateException('Phase unbekannt');
        $participants = [];
        foreach (Fields::arr($a, 'participants') as $key => $raw) {
            if (!is_array($raw)) {
                throw new CorruptStateException('Teilnehmer ungültig');
            }
            $p = Participant::fromArray($raw);
            if ((int) $key !== $p->slot || isset($participants[$p->slot])) {
                throw new CorruptStateException('Slot ungültig: ' . $key);
            }
            $participants[$p->slot] = $p;
        }
        if ($participants === []) {
            throw new CorruptStateException('Keine Teilnehmer');
        }
        $seen = [];
        foreach ($participants as $p) {
            foreach ($p->allCards() as $card) {
                if (isset($seen[$card['id']])) {
                    throw new CorruptStateException('Karten-ID doppelt: ' . $card['id']);
                }
                $seen[$card['id']] = true;
            }
            foreach ($p->statuses as $s) {
                if (!isset($participants[$s['sourceSlot']])) {
                    throw new CorruptStateException('Status mit unbekannter Quelle');
                }
            }
        }
        ksort($participants);
        return new self(
            Fields::str($a, 'kind'),
            Fields::int($a, 'round'),
            $phase,
            Fields::int($a, 'version'),
            Fields::int($a, 'rngCursor'),
            Fields::int($a, 'seq'),
            $participants,
            Fields::arr($a, 'snapshot'),
            Fields::optArr($a, 'boss'),
            Fields::int($a, 'timeouts'),
            Fields::int($a, 'roundOpenedAtMs'),
            Fields::int($a, 'fastActionStreak'),
            Fields::optArr($a, 'tutorial'),
            array_key_exists('ai', $a) ? Fields::arr($a, 'ai') : [],
            array_key_exists('animationGraceMs', $a) ? Fields::int($a, 'animationGraceMs', 0, 3_600_000) : 0,
        );
    }

    /**
     * Prüft den Zustand gegen den eingefrorenen Snapshot (Ruling 13): Snapshot vollständig, Kampfart bekannt, jede Karte
     * verweist auf einen Zauber im Snapshot, jeder Status auf eine Statusdefinition, jeder Gegner auf eine Gegnerdefinition,
     * Essenz ≤ Maximum, Resonanzstufe ≤ Tabellenlänge, Bossdaten gültig.
     * @throws CorruptStateException
     */
    public function validateAgainstSnapshot(): void
    {
        foreach (['spells', 'statuses', 'reactions', 'combat', 'enemies'] as $key) {
            if (!is_array($this->snapshot[$key] ?? null)) {
                throw new CorruptStateException('Snapshot unvollständig: ' . $key);
            }
        }
        /** @var array{spells: array<mixed>, statuses: array<mixed>, combat: array<mixed>, enemies: array<mixed>} $snap */
        $snap = $this->snapshot;
        if (!in_array($this->kind, self::KINDS, true)) {
            throw new CorruptStateException('Kampfart unbekannt: ' . $this->kind);
        }
        $essence = $snap['combat']['essence'] ?? null;
        $essenceMax = is_array($essence) && is_int($essence['max'] ?? null) ? $essence['max'] : null;
        $resonance = $snap['combat']['resonancePct'] ?? null;
        if ($essenceMax === null || !is_array($resonance)) {
            throw new CorruptStateException('Kampfkonstanten unvollständig');
        }
        foreach ($this->participants as $p) {
            foreach ($p->allCards() as $card) {
                if (!is_array($snap['spells'][$card['spell']] ?? null)) {
                    throw new CorruptStateException('Karte ohne Zauber im Snapshot: ' . $card['spell']);
                }
            }
            foreach ($p->statuses as $st) {
                if (!is_array($snap['statuses'][$st['key']] ?? null)) {
                    throw new CorruptStateException('Status nicht im Snapshot: ' . $st['key']);
                }
            }
            if ($p->enemyKey !== null && !is_array($snap['enemies'][$p->enemyKey] ?? null)) {
                throw new CorruptStateException('Gegner nicht im Snapshot: ' . $p->enemyKey);
            }
            if ($p->essence > $essenceMax) {
                throw new CorruptStateException('Essenz über dem Maximum');
            }
            if ($p->resonance['count'] > count($resonance) || ($p->resonance['count'] > 0 && $p->resonance['school'] === null)) {
                throw new CorruptStateException('Resonanz ungültig');
            }
        }
        if ($this->boss !== null) {
            $slot = $this->boss['slot'] ?? null;
            $phase = $this->boss['phase'] ?? null;
            if (!is_int($slot) || !isset($this->participants[$slot]) || !is_int($phase) || $phase < 1 || $phase > 3) {
                throw new CorruptStateException('Bossdaten ungültig');
            }
        }
    }
}
