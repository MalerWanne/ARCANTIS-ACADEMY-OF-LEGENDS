<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat;

use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\CombatEngine;
use Arcantis\Domain\Combat\Engine\CorruptStateException;
use Arcantis\Domain\Combat\Engine\Phase;
use Arcantis\Domain\Combat\Engine\RuleViolation;
use Arcantis\Domain\World\ContentRepository;
use Arcantis\Domain\World\WorldService;
use Arcantis\Infra\Clock;
use Arcantis\Infra\Crypto;
use Arcantis\Infra\Database;
use Arcantis\Infra\Logger;

/**
 * Kampf-Recovery ohne Dauerprozess (M3-B Task 11, Spec 14.5): Abwesenheit ist kein Abbruch.
 *
 * - sweep() (cron:run, höchstens $limit Kämpfe je Lauf, je Kampf eine eigene kurze Transaktion): abgelaufene Frist →
 *   höchstens combat.catchUpRoundsMax (2) Runden CombatEngine::timeout (2 Fristen in Folge → die Engine pausiert);
 *   pausiert ≥ combat.abortPausedHours (24 h) → aborted (Ereignis result {reason: inactive}); beschädigter Zustand →
 *   aborted + anti_cheat_events combat_invalid; Figur gelöscht (Teilnehmer-character_id NULL durch ON DELETE SET NULL
 *   oder characters.deleted_at gesetzt) → aborted {reason: character_deleted} ohne Meldung; danach mit dem Restbudget
 *   in_combat-Zeilen ohne laufende Sitzung → freigeben.
 * - checkCharacter() (ERSTER Schritt jedes schreibenden Kampfaufrufs in CombatService und jeder schreibenden
 *   Weltanfrage einer Figur im Kampf, Ruling 24): gibt nur verwaiste, beendete, beschädigte oder seit 24 h pausierte
 *   Kämpfe frei. Ein gültiger laufender Kampf bleibt unverändert (die Welt antwortet weiter 409 in_combat); es wird
 *   hier nichts nachgeholt – das tun resume/action/flee/exchange und cron. Ändert genau dann etwas, wenn die Figur
 *   danach frei ist; läuft deshalb gefahrlos innerhalb der Welttransaktion mit.
 * - release() (combat:release): Betreiber-Abbruch {reason: operator_release}, keine Meldung; Audit schreibt der Aufrufer.
 *
 * Sperrreihenfolge wie überall: character_combat_state (CombatLock::acquire) → character_positions → combat_sessions →
 * Teilnehmer/Aktionen/Ereignisse. Ein Kampf einer hart gelöschten Figur hat keine Kampfzeile; dann wird nur die Sitzung
 * gesperrt.
 *
 * Recovery schreibt NIE Belohnungen (Ruling 22): ein beim Nachholen erreichter Sieg wird als Ergebnis gespeichert und die
 * Figur kehrt zurück (Abklingzeit wie bei einem normalen Ende, CombatGate::conclude), aber ohne combat_rewards, EP,
 * Gold, Journal oder Meilensteine. Diese Klasse hat bewusst keinen Zugriff auf den Belohnungsdienst.
 */
final class CombatRecovery
{
    public const SWEEP_LIMIT = 50;
    /** Vorgabe, falls der Kampf-Snapshot keinen Wert trägt (shared/data/combat.json abortPausedHours). */
    public const ABORT_PAUSED_HOURS = 24;
    public const CATCH_UP_ROUNDS = 2;

    private const NONE = 'none';
    private const RELEASED = 'released';
    private const ABORTED = 'aborted';

    private readonly CombatLock $lock;
    private readonly CombatRepository $repo;
    private readonly CombatGate $gate;

    public function __construct(
        private readonly Database $db,
        private readonly Clock $clock,
        Crypto $crypto,
        ContentRepository $maps,
        private readonly ?Logger $logger = null,
    ) {
        $this->lock = new CombatLock($db);
        $this->repo = new CombatRepository($db, $crypto, $clock);
        // CombatGate::finish braucht die Welt nicht; eine eigene WorldService-Instanz ohne Recovery-Haken vermeidet den Zyklus.
        $this->gate = new CombatGate($db, $clock, $maps, new WorldService($db, $clock, $maps, new CombatState($db)));
    }

    /**
     * Ein Durchgang für cron:run.
     * caughtUp = Kämpfe mit nachgeholten Runden, paused = davon jetzt pausiert, aborted = abgebrochene Sitzungen,
     * released = in die Welt zurückgekehrte Figuren (durch Abbruch, durch ein beim Nachholen erreichtes Ende oder als
     * verwaiste Kampfzeile).
     * @return array{caughtUp: int, paused: int, aborted: int, released: int}
     */
    public function sweep(int $limit = self::SWEEP_LIMIT): array
    {
        $counts = ['caughtUp' => 0, 'paused' => 0, 'aborted' => 0, 'released' => 0];
        if ($limit < 1) {
            return $counts;
        }
        $ids = array_map(static fn (array $r): int => (int) $r['id'], $this->db->all(
            "SELECT s.id FROM combat_sessions s
              WHERE (s.status = 'active' AND s.deadline_at <= ?)
                 OR (s.status = 'paused' AND s.paused_at <= ?)
                 OR (s.status IN ('active', 'paused') AND EXISTS (
                        SELECT 1 FROM combat_participants p LEFT JOIN characters c ON c.id = p.character_id
                         WHERE p.combat_id = s.id AND p.kind = 'character' AND (p.character_id IS NULL OR c.deleted_at IS NOT NULL)))
              ORDER BY s.updated_at, s.id
              LIMIT ?",
            [$this->clock->sql(), $this->clock->sql(-self::ABORT_PAUSED_HOURS * 3600), $limit],
        ));
        foreach ($ids as $id) {
            $this->isolated('combat_sweep_failed', ['combatId' => $id], function () use ($id, &$counts): void {
                $this->sweepSession($id, $counts);
            });
        }
        $remaining = $limit - count($ids);
        if ($remaining > 0) {
            $orphans = $this->db->all(
                "SELECT c.character_id FROM character_combat_state c
                   LEFT JOIN combat_sessions s ON s.ref = c.combat_ref
                  WHERE c.status = 'in_combat' AND (s.id IS NULL OR s.status NOT IN ('active', 'paused'))
                  ORDER BY c.updated_at, c.character_id
                  LIMIT ?",
                [$remaining],
            );
            foreach ($orphans as $o) {
                $characterId = (int) $o['character_id'];
                $this->isolated('combat_release_failed', ['characterId' => $characterId], function () use ($characterId, &$counts): void {
                    if ($this->check($characterId) === self::RELEASED) {
                        $counts['released']++;
                    }
                });
            }
        }
        return $counts;
    }

    /**
     * Gibt die Figur frei, wenn ihr Kampf verwaist, beendet, beschädigt oder seit 24 h pausiert ist; ein gültiger
     * laufender Kampf bleibt (siehe Klassenkommentar). Eigene Transaktion oder – innerhalb einer laufenden – in ihr.
     */
    public function checkCharacter(int $characterId): void
    {
        $this->check($characterId);
    }

    /**
     * Betreiber-Abbruch (combat:release): laufende Sitzung aborted {reason: operator_release}, Figur an die
     * Rückkehrposition, keine Belohnung, keine Abklingzeit, keine Anti-Cheat-Meldung. Null, wenn die Figur nicht im
     * Kampf ist. Der Audit-Eintrag gehört in dieselbe Transaktion (Aufrufer).
     * @return array{combatRef: string, sessionAborted: bool, return: array{map: string, x: float, y: float}}|null
     */
    public function release(int $characterId): ?array
    {
        return $this->db->transaction(function () use ($characterId): ?array {
            $current = $this->lock->acquire($characterId);
            if ($current['status'] !== 'in_combat' || $current['combatRef'] === null) {
                return null;
            }
            $this->lockPosition($characterId);
            $row = $this->db->one('SELECT id, status FROM combat_sessions WHERE ref = ? FOR UPDATE', [$current['combatRef']]);
            $aborted = $row !== null && in_array($row['status'], CombatRepository::ACTIVE, true);
            if ($aborted) {
                $this->repo->abort((int) $row['id'], 'operator_release');
            }
            $back = $this->gate->finish($characterId, $current['combatRef'], 'aborted', null, 0);
            return ['combatRef' => $current['combatRef'], 'sessionAborted' => $aborted, 'return' => $back];
        });
    }

    /**
     * Beschädigter Zustand (gemeinsam mit CombatService): Sitzung aborted {reason: invalid}, Meldung combat_invalid
     * (Engine-Fehler TypeError/ValueError zusätzlich als engineError und im Anwendungslog), Figur frei ohne Belohnung.
     * Voraussetzung: Kampfzeile, Position und Sitzung sind in dieser Transaktion gesperrt.
     * @param array<string, mixed> $row
     * @return bool ob die Figur dabei freigegeben wurde
     */
    public function abortInvalid(int $characterId, array $row, \Throwable $e): bool
    {
        $ref = (string) $row['ref'];
        $details = ['combatRef' => $ref, 'reason' => $e instanceof RuleViolation ? $e->reason : $e->getMessage()];
        $previous = $e->getPrevious();
        if ($previous instanceof \TypeError || $previous instanceof \ValueError) {
            // Engine-Fehler (kein manipulierter Zustand): getrennt erkennbar im Bericht und im Fehlerprotokoll.
            $details['engineError'] = $previous::class . ': ' . $previous->getMessage() . ' @ ' . basename($previous->getFile()) . ':' . $previous->getLine();
            $this->logger?->error('combat_engine_error', ['combatRef' => $ref, 'type' => $previous::class, 'msg' => $previous->getMessage(),
                'at' => $previous->getFile() . ':' . $previous->getLine()]);
        }
        $this->repo->abort((int) $row['id'], 'invalid');
        $this->repo->report($characterId, 'combat_invalid', $details);
        return $this->releaseIfCurrent($characterId, $ref);
    }

    /**
     * Abgelaufene Runden als `pass` nachholen, höchstens combat.catchUpRoundsMax (2); nach pauseAfterTimeouts Fristen in
     * Folge pausiert die Engine selbst. Gemeinsam mit CombatService (Nachholen je Anfrage).
     * @param array<int, mixed> $events
     * @param array<int, mixed> $actions
     * @return int nachgeholte Runden
     * @throws CorruptStateException|RuleViolation
     */
    public static function catchUp(BattleState $s, int $slot, int $nowMs, array &$events, array &$actions): int
    {
        $max = $s->snapshot['combat']['catchUpRoundsMax'] ?? self::CATCH_UP_ROUNDS;
        $max = is_int($max) && $max >= 0 ? $max : self::CATCH_UP_ROUNDS;
        $n = 0;
        while ($n < $max && $s->phase === Phase::SELECT_ACTION && $nowMs >= CombatEngine::deadlineMs($s)) {
            $round = $s->round;
            array_push($events, ...CombatEngine::timeout($s, $nowMs));
            $actions[] = ['round' => $round, 'slot' => $slot, 'action' => 'pass', 'source' => 'timeout'];
            $s->fastActionStreak = 0; // eine verpasste Runde unterbricht die Serie schneller Aktionen
            $n++;
        }
        return $n;
    }

    // ---------------------------------------------------------------------------------------------

    /** @param array{caughtUp: int, paused: int, aborted: int, released: int} $counts */
    private function sweepSession(int $id, array &$counts): void
    {
        // Teilnehmer ungesperrt lesen, um die Sperrreihenfolge einzuhalten (Kampfzeile vor der Sitzung).
        $participant = $this->db->one(
            "SELECT p.slot, p.character_id, c.deleted_at FROM combat_participants p LEFT JOIN characters c ON c.id = p.character_id
              WHERE p.combat_id = ? AND p.kind = 'character' ORDER BY p.slot LIMIT 1",
            [$id],
        );
        $characterId = $participant === null || $participant['character_id'] === null ? null : (int) $participant['character_id'];
        $this->db->transaction(function () use ($id, $participant, $characterId, &$counts): void {
            if ($characterId !== null) {
                $this->lock->acquire($characterId);
                $this->lockPosition($characterId);
            }
            $row = $this->db->one('SELECT * FROM combat_sessions WHERE id = ? FOR UPDATE', [$id]);
            if ($row === null || !in_array($row['status'], CombatRepository::ACTIVE, true)) {
                return; // inzwischen von einer Spieleranfrage beendet
            }
            $ref = (string) $row['ref'];

            if ($characterId === null || $participant['deleted_at'] !== null) {
                // Review Focus 5: Figur gelöscht → sauber abbrechen, keine Meldung, keine Belohnung.
                $this->repo->abort($id, 'character_deleted');
                $counts['aborted']++;
                if ($characterId !== null && $this->releaseIfCurrent($characterId, $ref)) {
                    $counts['released']++;
                }
                return;
            }

            $row['viewer_slot'] = (int) $participant['slot'];
            try {
                $state = $this->repo->loadState($row);
            } catch (CorruptStateException $e) {
                $this->countAbort($counts, $this->abortInvalid($characterId, $row, $e));
                return;
            }

            if ($state->phase === Phase::PAUSED) {
                if ($this->pauseExpired($row, $state)) {
                    $this->countAbort($counts, $this->abortInactive($characterId, $row));
                }
                return;
            }

            $events = [];
            $actions = [];
            try {
                $rounds = self::catchUp($state, (int) $participant['slot'], $this->nowMs(), $events, $actions);
            } catch (CorruptStateException | RuleViolation $e) {
                $this->countAbort($counts, $this->abortInvalid($characterId, $row, $e));
                return;
            }
            if ($rounds === 0) {
                return;
            }
            /** @var list<array{seq: int, round: int, type: string, payload: array<string, mixed>}> $events */
            /** @var list<array{round: int, slot: int, action: string, card?: string|null, target?: int|null, source: string}> $actions */
            $this->repo->save($id, $state, $events, null, $actions);
            $counts['caughtUp']++;
            if ($state->phase === Phase::PAUSED) {
                $counts['paused']++;
            }
            // Ende beim Nachholen (z. B. Gegner fällt an einem Schadensstatus): Ergebnis und Rückkehr, KEINE Belohnung.
            if (CombatEngine::result($state) !== null && $this->currentRef($characterId) === $ref
                && $this->gate->conclude($characterId, $row, $state) !== null) {
                $counts['released']++;
            }
        });
    }

    /** @return string NONE | RELEASED | ABORTED */
    private function check(int $characterId): string
    {
        if ($this->db->scalar("SELECT 1 FROM character_combat_state WHERE character_id = ? AND status = 'in_combat'", [$characterId]) === null) {
            return self::NONE; // schneller Weg ohne Sperre: nicht im Kampf
        }
        return $this->db->transaction(function () use ($characterId): string {
            $current = $this->lock->acquire($characterId);
            if ($current['status'] !== 'in_combat') {
                return self::NONE;
            }
            $this->lockPosition($characterId);
            $ref = $current['combatRef'];
            if ($ref === null) {
                // Ohne Referenz gibt es keinen Kampf und keine gespeicherte Rückkehrposition: nur die Zeile zurücksetzen.
                $this->db->run(
                    "UPDATE character_combat_state SET status = 'idle', combat_id = NULL, return_map = NULL, return_x = NULL, return_y = NULL,
                            state_version = state_version + 1, updated_at = UTC_TIMESTAMP(3) WHERE character_id = ?",
                    [$characterId],
                );
                return self::RELEASED;
            }
            $row = $this->db->one('SELECT * FROM combat_sessions WHERE ref = ? FOR UPDATE', [$ref]);
            $slot = $row === null ? null : $this->db->scalar(
                "SELECT slot FROM combat_participants WHERE combat_id = ? AND character_id = ? AND kind = 'character'",
                [(int) $row['id'], $characterId],
            );
            if ($row === null || $slot === null || !in_array($row['status'], CombatRepository::ACTIVE, true)) {
                // Verwaist oder beendet: nur die Kampfzeile freigeben (eine fremde Sitzung bleibt unberührt).
                $this->gate->finish($characterId, $ref, 'aborted', null, 0);
                return self::RELEASED;
            }
            $row['viewer_slot'] = (int) $slot;
            try {
                $state = $this->repo->loadState($row);
            } catch (CorruptStateException $e) {
                $this->abortInvalid($characterId, $row, $e);
                return self::ABORTED;
            }
            if ($state->phase === Phase::PAUSED && $this->pauseExpired($row, $state)) {
                $this->abortInactive($characterId, $row);
                return self::ABORTED;
            }
            return self::NONE;
        });
    }

    /** @param array<string, mixed> $row */
    private function abortInactive(int $characterId, array $row): bool
    {
        $this->repo->abort((int) $row['id'], 'inactive');
        return $this->releaseIfCurrent($characterId, (string) $row['ref']);
    }

    /** Figur nur freigeben, wenn ihre Kampfzeile noch auf genau diesen Kampf zeigt. */
    private function releaseIfCurrent(int $characterId, string $ref): bool
    {
        if ($this->currentRef($characterId) !== $ref) {
            return false;
        }
        $this->gate->finish($characterId, $ref, 'aborted', null, 0);
        return true;
    }

    private function currentRef(int $characterId): ?string
    {
        $ref = $this->db->scalar("SELECT combat_ref FROM character_combat_state WHERE character_id = ? AND status = 'in_combat'", [$characterId]);
        return $ref === null ? null : (string) $ref;
    }

    /** @param array<string, mixed> $row */
    private function pauseExpired(array $row, BattleState $state): bool
    {
        $hours = $state->snapshot['combat']['abortPausedHours'] ?? self::ABORT_PAUSED_HOURS;
        $hours = is_int($hours) && $hours > 0 ? $hours : self::ABORT_PAUSED_HOURS;
        return $row['paused_at'] !== null && (string) $row['paused_at'] <= $this->clock->sql(-$hours * 3600);
    }

    /** Positionszeile nach der Kampfzeile sperren (Sperrreihenfolge, wie WorldService::lockPosition erzwungen). */
    private function lockPosition(int $characterId): void
    {
        CombatLock::assertHeld($this->db, $characterId);
        $this->db->one('SELECT character_id FROM character_positions WHERE character_id = ? FOR UPDATE', [$characterId]);
    }

    /** @param array{caughtUp: int, paused: int, aborted: int, released: int} $counts */
    private function countAbort(array &$counts, bool $released): void
    {
        $counts['aborted']++;
        if ($released) {
            $counts['released']++;
        }
    }

    /**
     * Ein Kampf darf den Durchgang nicht anhalten: Fehler (z. B. eine gleichzeitig hart gelöschte Figur) werden
     * protokolliert, die Transaktion dieses Kampfes ist zurückgerollt, der nächste Lauf versucht es erneut. Ohne Logger
     * (Tests, direkte Aufrufe) wird der Fehler weitergeworfen, damit er sichtbar bleibt.
     * @param array<string, mixed> $context
     */
    private function isolated(string $message, array $context, callable $fn): void
    {
        try {
            $fn();
        } catch (\Throwable $e) {
            if ($this->logger === null) {
                throw $e;
            }
            $this->logger->error($message, $context + ['type' => $e::class, 'msg' => $e->getMessage()]);
        }
    }

    private function nowMs(): int
    {
        return (int) round($this->clock->micro() * 1000);
    }
}
