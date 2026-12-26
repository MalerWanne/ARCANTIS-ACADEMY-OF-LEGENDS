<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat;

use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\CombatEngine;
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
     * @return array<string, mixed>
     */
    public static function for(BattleState $s, int $viewerSlot, array $row, array $events, ?int $nowMs = null, ?array $rewards = null): array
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
     * Ansicht einer beendeten oder abgebrochenen Sitzung ohne lesbaren Zustand.
     * @return array<string, mixed>
     */
    public static function ended(string $ref, string $status): array
    {
        return ['inCombat' => false, 'combatRef' => $ref, 'status' => $status, 'result' => $status];
    }
}
