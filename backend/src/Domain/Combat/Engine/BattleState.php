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
    /**
     * @param array<int, Participant> $participants nach Slot
     * @param array<string, mixed> $snapshot
     * @param array<string, mixed>|null $boss
     * @param array<string, mixed>|null $tutorial
     * @param array<int, mixed> $ai verdecktes Gedächtnis der Gegner-KI je Slot (z. B. angekündigter Schlag), nie an den Client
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
        );
    }
}
