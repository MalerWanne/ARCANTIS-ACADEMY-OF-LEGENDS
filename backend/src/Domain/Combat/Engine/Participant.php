<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

/**
 * Teilnehmer eines Kampfes (Spieler, Gegner, Kristalle …). Veränderlich, JSON-serialisierbar.
 *
 * @phpstan-type Card array{id: string, spell: string}
 * @phpstan-type StatusInst array{key: string, turns: int, stacks: int, sourceSlot: int, order: int, value: int,
 *     school: string|null, ticks: int, permanent?: true}
 *
 * Statusinstanz: `turns` Restdauer (bei Betäubung: Zahl der noch entfallenden Aktionen), `value` Wert des Bausteins
 * (LP, %, Initiativepunkte), `school` nur bei Elementarresistenz/-verwundbarkeit (Schule oder "all"), `ticks` Zahl der
 * bisherigen Auslösungen (Fluch: Schaden = Wert × n in der n-ten Runde), `order` globale Einfügereihenfolge,
 * `permanent` (nur wenn true) dauerhafter Startstatus eines Gegners (Ruling 14): läuft nicht ab, Dauerverschiebungen
 * ändern ihn nicht; verbraucht oder entfernt setzt StatusEngine::reapplyPermanent ihn zum nächsten Rundenbeginn neu –
 * außer eine Reaktion hat ihn verbraucht: dann erst ab der Runde in `markerRearm[status]` (Abklingzeit, Fix-Runde 1).
 */
final class Participant
{
    /**
     * @param list<Card> $deck Ziehstapel (oberste Karte zuerst)
     * @param list<Card> $hand
     * @param list<Card> $discard
     * @param list<StatusInst> $statuses
     * @param array{school: string|null, count: int} $resonance
     * @param int $stunImmune verbleibende Rundenenden mit Betäubungsimmunität (StatusEngine)
     * @param array<string, int> $markerRearm dauerhafter Startstatus → erste Runde, zu deren Beginn er nach dem Verbrauch
     *                                        durch eine Reaktion zurückkehren darf (StatusEngine::MARKER_REARM_ROUNDS)
     */
    public function __construct(
        public int $slot,
        public string $team,
        public string $kind,
        public ?int $characterId,
        public ?string $enemyKey,
        public string $name,
        public string $school,
        public int $level,
        public int $hp,
        public int $hpMax,
        public int $mana,
        public int $manaMax,
        public int $essence,
        public int $initiative,
        public array $deck = [],
        public array $hand = [],
        public array $discard = [],
        public array $statuses = [],
        public array $resonance = ['school' => null, 'count' => 0],
        public int $exchangesRound = 0,
        public int $exchangesTotal = 0,
        public bool $defeated = false,
        public int $stunImmune = 0,
        public array $markerRearm = [],
    ) {
    }

    /** @return array<string, mixed> */
    public function toArray(): array
    {
        return [
            'slot' => $this->slot, 'team' => $this->team, 'kind' => $this->kind,
            'characterId' => $this->characterId, 'enemyKey' => $this->enemyKey, 'name' => $this->name,
            'school' => $this->school, 'level' => $this->level,
            'hp' => $this->hp, 'hpMax' => $this->hpMax, 'mana' => $this->mana, 'manaMax' => $this->manaMax,
            'essence' => $this->essence, 'initiative' => $this->initiative,
            'deck' => $this->deck, 'hand' => $this->hand, 'discard' => $this->discard,
            'statuses' => $this->statuses, 'resonance' => $this->resonance,
            'exchangesRound' => $this->exchangesRound, 'exchangesTotal' => $this->exchangesTotal,
            'defeated' => $this->defeated, 'stunImmune' => $this->stunImmune,
        ] + ($this->markerRearm === [] ? [] : ['markerRearm' => $this->markerRearm]);
    }

    /**
     * @param array<mixed> $a
     * @throws CorruptStateException
     */
    public static function fromArray(array $a): self
    {
        $hpMax = Fields::int($a, 'hpMax', 1);
        $manaMax = Fields::int($a, 'manaMax');
        $res = Fields::arr($a, 'resonance');
        $resSchool = Fields::optStr($res, 'school');
        $resCount = Fields::int($res, 'count');
        return new self(
            Fields::int($a, 'slot'),
            Fields::str($a, 'team'),
            Fields::str($a, 'kind'),
            Fields::optInt($a, 'characterId'),
            Fields::optStr($a, 'enemyKey'),
            Fields::str($a, 'name'),
            Fields::str($a, 'school'),
            Fields::int($a, 'level', 1),
            Fields::int($a, 'hp', 0, $hpMax),
            $hpMax,
            Fields::int($a, 'mana', 0, $manaMax),
            $manaMax,
            Fields::int($a, 'essence'),
            Fields::int($a, 'initiative', -1000, 100000),
            self::cards($a, 'deck'),
            self::cards($a, 'hand'),
            self::cards($a, 'discard'),
            self::statuses($a),
            ['school' => $resSchool, 'count' => $resCount],
            Fields::int($a, 'exchangesRound'),
            Fields::int($a, 'exchangesTotal'),
            Fields::bool($a, 'defeated'),
            Fields::int($a, 'stunImmune', 0, 10),
            self::markerRearm($a),
        );
    }

    /**
     * @param array<mixed> $a
     * @return array<string, int>
     * @throws CorruptStateException
     */
    private static function markerRearm(array $a): array
    {
        $out = [];
        foreach (array_key_exists('markerRearm', $a) ? Fields::arr($a, 'markerRearm') : [] as $key => $round) {
            if (!is_string($key) || !is_int($round) || $round < 0) {
                throw new CorruptStateException('Feld ungültig: markerRearm');
            }
            $out[$key] = $round;
        }
        return $out;
    }

    /** @return list<Card> alle Karten (Stapel, Hand, Ablage) */
    public function allCards(): array
    {
        return [...$this->deck, ...$this->hand, ...$this->discard];
    }

    /**
     * @param array<mixed> $a
     * @return list<Card>
     */
    private static function cards(array $a, string $key): array
    {
        $out = [];
        foreach (Fields::arr($a, $key) as $c) {
            if (!is_array($c) || !is_string($c['id'] ?? null) || preg_match('/^c-\d+$/', $c['id']) !== 1
                || !is_string($c['spell'] ?? null) || $c['spell'] === '') {
                throw new CorruptStateException('Karte ungültig in ' . $key);
            }
            $out[] = ['id' => $c['id'], 'spell' => $c['spell']];
        }
        return $out;
    }

    /**
     * @param array<mixed> $a
     * @return list<StatusInst>
     */
    private static function statuses(array $a): array
    {
        $out = [];
        foreach (Fields::arr($a, 'statuses') as $s) {
            if (!is_array($s)) {
                throw new CorruptStateException('Status ungültig');
            }
            $inst = [
                'key' => Fields::str($s, 'key'),
                'turns' => Fields::int($s, 'turns'),
                'stacks' => Fields::int($s, 'stacks', 1),
                'sourceSlot' => Fields::int($s, 'sourceSlot'),
                'order' => Fields::int($s, 'order'),
                'value' => Fields::int($s, 'value'),
                'school' => Fields::optStr($s, 'school'),
                'ticks' => Fields::int($s, 'ticks'),
            ];
            if (array_key_exists('permanent', $s)) {
                if ($s['permanent'] !== true) {
                    throw new CorruptStateException('Feld ungültig: permanent');
                }
                $inst['permanent'] = true;
            }
            $out[] = $inst;
        }
        return $out;
    }
}
