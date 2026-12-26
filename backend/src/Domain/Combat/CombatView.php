<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat;

use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\CombatEngine;
use Arcantis\Domain\Combat\Engine\Participant;
use Arcantis\Domain\Combat\Engine\Phase;

/**
 * Antwort an den Client (Spec 14.4): nur, was der Spieler sehen darf.
 * Nie enthalten: Seed, verdecktes KI-Gedächtnis (`ai`), Hände/Stapel/Ablagen anderer Teilnehmer, Reihenfolge des
 * eigenen Ziehstapels, Snapshot-Definitionen. Gegner zeigen nur öffentliche Werte; eine Ankündigung (`announce`) erscheint
 * nur, weil sie bereits als Ereignis `announce` öffentlich ist (Zauber und Runde, ohne Karteninstanz).
 *
 * Belohnungsfelder (CombatService ergänzt sie an der Sicht): `rewards` = Belohnung des in dieser Antwort entschiedenen
 * Sieges; `rewardPending: true` = Sieg, dessen Belohnungsschritt gescheitert ist (folgt mit der nächsten eigenen Anfrage);
 * `rewardsGranted` = in DIESER Anfrage ausgezahlte ausstehende Belohnung früherer Kämpfe (Entscheidung E1, nur in der
 * Antwort, die vergeben hat; bei einer Ablehnung in `state`).
 *
 * @phpstan-import-type Event from CombatEngine
 */
final class CombatView
{
    /**
     * @param array<string, mixed> $row Sitzungszeile (ref, kind, status)
     * @param list<Event> $events
     * @param int|null $nowMs Serverzeit für deadlinePassed (null = nicht abgelaufen)
     * @param array<string, mixed>|null $rewards Belohnung bei Sieg
     * @param bool $withCards false bei `since`-Deltas: dann entfällt `cards` (Kartendefinitionen, siehe cards())
     * @return array<string, mixed>
     */
    public static function for(BattleState $s, int $viewerSlot, array $row, array $events, ?int $nowMs = null, ?array $rewards = null, bool $withCards = true): array
    {
        $me = $s->participants[$viewerSlot] ?? null;
        $deadline = $s->phase === Phase::SELECT_ACTION ? CombatEngine::deadlineMs($s) : null;
        $exchange = is_array($s->snapshot['combat']['exchange'] ?? null) ? $s->snapshot['combat']['exchange'] : [];
        $perRound = is_int($exchange['perRound'] ?? null) ? $exchange['perRound'] : 0;
        $perCombat = is_int($exchange['perCombat'] ?? null) ? $exchange['perCombat'] : 0;
        $view = [
            'inCombat' => !$s->phase->isTerminal(),
            'combatRef' => (string) $row['ref'],
            'kind' => $s->kind,
            'status' => CombatRepository::status($s),
            'phase' => $s->phase->value,
            'round' => $s->round,
            'stateVersion' => $s->version,
            'deadlineAt' => $deadline,
            'deadlinePassed' => $deadline !== null && $nowMs !== null && $nowMs >= $deadline,
            'paused' => $s->phase === Phase::PAUSED,
            'you' => $me === null ? null : [
                'slot' => $me->slot, 'hp' => $me->hp, 'hpMax' => $me->hpMax, 'mana' => $me->mana, 'manaMax' => $me->manaMax,
                'essence' => $me->essence,
                'hand' => array_map(static fn (array $c): array => ['id' => $c['id'], 'spell' => $c['spell']], $me->hand),
                'deckCount' => count($me->deck), 'discardCount' => count($me->discard),
                'exchangesLeft' => max(0, min($perRound - $me->exchangesRound, $perCombat - $me->exchangesTotal)),
            ],
            'participants' => [],
            'events' => $events,
            'lastSeq' => $s->seq,
        ];
        if ($withCards && $me !== null) {
            $view['cards'] = self::cards($s, $me);
        }
        foreach ($s->participants as $p) {
            $entry = [
                'slot' => $p->slot, 'team' => $p->team, 'kind' => $p->kind, 'name' => $p->name, 'school' => $p->school,
                'level' => $p->level, 'hp' => $p->hp, 'hpMax' => $p->hpMax, 'defeated' => $p->defeated,
                'statuses' => array_map(
                    static fn (array $st): array => ['key' => $st['key'], 'turns' => $st['turns'], 'stacks' => $st['stacks']],
                    $p->statuses,
                ),
            ];
            if ($p->enemyKey !== null) {
                $entry['enemyKey'] = $p->enemyKey;
                $memo = $s->ai[$p->slot] ?? null;
                if (is_array($memo) && is_string($memo['spell'] ?? null) && is_int($memo['round'] ?? null) && $memo['round'] >= $s->round) {
                    $entry['announce'] = ['spell' => $memo['spell'], 'round' => $memo['round']];
                }
            }
            $view['participants'][] = $entry;
        }
        $view['spellNames'] = self::spellNames($s, $events);
        if ($s->boss !== null) {
            $judgement = $s->boss['judgementRound'] ?? null;
            $view['boss'] = [
                'phase' => $s->boss['phase'] ?? null,
                'shieldSchool' => $s->boss['shieldSchool'] ?? null,
                'judgmentIn' => is_int($judgement) && $judgement >= $s->round ? $judgement - $s->round : null,
            ];
        }
        $result = CombatEngine::result($s);
        if ($result !== null) {
            $view['result'] = $result;
        }
        if ($rewards !== null) {
            $view['rewards'] = $rewards;
        }
        return $view;
    }

    /**
     * Anzeigenamen (Snapshot) der Zauber, die in den ausgelieferten Ereignissen (`cast`, `announce`, `announce_cancel`:
     * `spell` bzw. `mechanic`) oder in einer offenen Ankündigung (`participants[].announce`) stehen – also nur, was
     * der Client ohnehin schon sieht, nie ein Gegnerdeck. Auch in `since`-Deltas enthalten.
     * @param list<Event> $events
     * @return array<string, string>
     */
    private static function spellNames(BattleState $s, array $events): array
    {
        $spells = is_array($s->snapshot['spells'] ?? null) ? $s->snapshot['spells'] : [];
        $keys = [];
        foreach ($events as $e) {
            if (in_array($e['type'], ['cast', 'announce', 'announce_cancel'], true)) {
                foreach (['spell', 'mechanic'] as $field) {
                    if (is_string($e['payload'][$field] ?? null)) {
                        $keys[] = $e['payload'][$field];
                    }
                }
            }
        }
        foreach ($s->ai as $memo) {
            if (is_array($memo) && is_string($memo['spell'] ?? null) && is_int($memo['round'] ?? null) && $memo['round'] >= $s->round) {
                $keys[] = $memo['spell'];
            }
        }
        $out = [];
        foreach ($keys as $key) {
            $name = is_array($spells[$key] ?? null) ? ($spells[$key]['name'] ?? null) : null;
            if (is_string($name) && $name !== '') {
                $out[$key] = $name;
            }
        }
        return $out;
    }

    /**
     * Kartendefinitionen aller Zauber im Deck des Betrachters (Stapel, Hand, Ablage) aus dem eingefrorenen Snapshot,
     * nie aus dem aktuellen Content. `value.amount` ist der Basiswert aus dem Content (vor Schule, Resonanz, Widerstand
     * und Krit); `rarity` `legendary` heißt hier `signature`. `text` ist leer, solange der Content keinen Spielertext je
     * Zauber führt (`purpose` ist eine Entwicklernotiz und wird nicht ausgeliefert). Gegnerdaten (`ai`, Decks) fehlen.
     * @return array<string, array<string, mixed>>
     */
    private static function cards(BattleState $s, Participant $me): array
    {
        $spells = is_array($s->snapshot['spells'] ?? null) ? $s->snapshot['spells'] : [];
        $out = [];
        foreach ($me->allCards() as $card) {
            $key = $card['spell'];
            $def = $spells[$key] ?? null;
            if (isset($out[$key]) || !is_array($def)) {
                continue;
            }
            $out[$key] = self::cardDef($key, $def);
        }
        return $out;
    }

    /**
     * Alle Zauber aus content/spells als Kartendefinitionen (JSON, Reihenfolge wie im Content: Schulen alphabetisch,
     * je Schule nach Freischaltstufe). Nur Entwicklerwerkzeug, kein Endpunkt.
     */
    public static function cardCatalogJson(string $root): string
    {
        $content = CombatContent::load($root . '/content', $root . '/shared/data');
        $cards = [];
        foreach ($content->spells() as $key => $def) {
            $cards[] = self::cardDef((string) $key, $def);
        }
        $doc = ['generatedBy' => 'tools/content/export-card-catalog.php', 'source' => 'CombatView::cardDef', 'cards' => $cards];
        return json_encode($doc, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT) . "\n";
    }

    /**
     * Kartendefinition eines Zaubers, wie `CombatView.cards` sie ausliefert. Öffentlich nur für die Entwickler-Übersicht
     * aller Karten (tools/content/export-card-catalog.php schreibt damit client/src/battle/dev/cardCatalog.json).
     * @param array<mixed> $def
     * @return array<string, mixed>
     */
    public static function cardDef(string $key, array $def): array
    {
        $cost = is_array($def['cost'] ?? null) ? $def['cost'] : [];
        $effects = array_values(array_filter(is_array($def['effects'] ?? null) ? $def['effects'] : [], 'is_array'));
        // Hauptwert: erster unbedingter Schaden-/Heil-/Schildeffekt, sonst der erste bedingte.
        $primary = null;
        foreach ([false, true] as $conditional) {
            foreach ($effects as $i => $e) {
                if (in_array($e['type'] ?? null, ['damage', 'drain', 'heal', 'shield'], true) && is_int($e['base'] ?? null)
                    && (isset($e['condition']) === $conditional)) {
                    $primary = $i;
                    break 2;
                }
            }
        }
        $value = ['kind' => 'none', 'amount' => 0];
        $list = [];
        foreach ($effects as $i => $e) {
            $type = (string) ($e['type'] ?? '');
            if ($i === $primary) {
                $value = ['kind' => $type === 'drain' ? 'damage' : $type, 'amount' => (int) $e['base']];
                if ($type !== 'drain') {
                    continue;
                }
                // Entzug: Schaden ist der Hauptwert, die Heilung bleibt als eigener Effekt sichtbar.
                $list[] = ['kind' => 'heal_pct', 'target' => 'self', 'amount' => (int) ($e['healPct'] ?? 0)];
                continue;
            }
            $entry = ['kind' => $type, 'target' => (string) ($e['target'] ?? 'self')];
            if (is_string($e['status'] ?? null)) {
                $entry['status'] = $e['status'];
            }
            foreach (['school', 'side'] as $field) {
                if (is_string($e[$field] ?? null)) {
                    $entry[$field] = $e[$field];
                }
            }
            if (is_int($e['stacks'] ?? null)) {
                $entry['stacks'] = $e['stacks'];
            }
            $turns = $e['duration'] ?? null;
            if (is_int($turns)) {
                $entry['turns'] = $turns;
            }
            foreach (['value', 'base', 'delta', 'count'] as $field) {
                if (is_int($e[$field] ?? null)) {
                    $entry['amount'] = $e[$field];
                    break;
                }
            }
            if (is_array($e['condition'] ?? null) && $e['condition'] !== []) {
                $entry['condition'] = $e['condition']; // strukturiert wie im Content, der Client formuliert den Text
            }
            $list[] = $entry;
        }
        $rarity = (string) ($def['rarity'] ?? 'common');
        return [
            'key' => $key, 'name' => (string) ($def['name'] ?? $key), 'school' => (string) ($def['school'] ?? ''),
            'rarity' => $rarity === 'legendary' ? 'signature' : $rarity,
            'essence' => (int) ($cost['essence'] ?? 0), 'mana' => (int) ($cost['mana'] ?? 0),
            'accuracy' => (int) ($def['accuracy'] ?? 100), 'target' => (string) ($def['target'] ?? 'self'),
            'speed' => (string) ($def['speed'] ?? 'normal'), 'value' => $value, 'effects' => $list, 'text' => '',
        ];
    }

    /**
     * Ansicht einer beendeten oder abgebrochenen Sitzung ohne lesbaren Zustand.
     * @return array<string, mixed>
     */
    public static function ended(string $ref, string $status): array
    {
        return ['inCombat' => false, 'combatRef' => $ref, 'status' => $status, 'result' => $status];
    }
}
