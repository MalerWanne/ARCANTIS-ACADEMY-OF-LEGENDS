<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat;

use Arcantis\Domain\Character\CharacterStats;
use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\Combat\Engine\DeckBuilder;
use Arcantis\Domain\Content\SharedData;
use Arcantis\Infra\Clock;
use Arcantis\Infra\Database;

/**
 * Siegbelohnung genau einmal (Spec 14.5/14.8). Nur CombatService hält eine Referenz (Test per Quelltextsuche); die
 * Recovery (Task 11) beendet Kämpfe ohne diesen Dienst. Zwei Aufrufwege, beide in der Transaktion einer EIGENEN
 * Anfrage des Spielers: das Kampfende im Kampf-POST (CombatService::finishIfDecided) und – Entscheidung E1, M3-C Task 3 –
 * die ausstehende Belohnung eines vom Cron gewonnenen bzw. mit gescheitertem Belohnungsschritt beendeten Kampfes
 * (combat_sessions.reward_pending, CombatService::grantPendingRewards). Die Tore unten machen beide Wege genau-einmal.
 *
 * Genau-einmal-Tore (Fix-Welle M3-B, I-4 / Ruling 50): `INSERT … ON DUPLICATE KEY UPDATE <pk> = <pk>` und rowCount()
 * – 1 = neu eingefügt, 0 = schon vorhanden (MariaDB meldet ohne CLIENT_FOUND_ROWS für eine unveränderte Zeile 0;
 * Database::connect setzt PDO::MYSQL_ATTR_FOUND_ROWS nicht, geprüft in RewardServiceTest). Anders als INSERT IGNORE
 * werden Fremdschlüssel-, CHECK- und Längenfehler NICHT zu Warnungen herabgestuft: ein echter Fehler (z. B. eine hart
 * gelöschte Figur) wirft und rollt das Kampfende zurück, statt still als „schon erledigt“ zu gelten.
 *
 * Sperrposition von `characters`: Beim Sieg hat CombatGate::finish (über CombatGate::conclude, vor diesem Dienst) die
 * Charakterzeile bereits per `UPDATE characters` exklusiv gesperrt; das `SELECT … FOR UPDATE` in addXp liest also eine
 * schon gehaltene Sperre (keine späte S→X-Aufwertung). Reihenfolge: character_combat_state → character_positions →
 * combat_sessions → Teilnehmer/Aktionen/Ereignisse → characters → character_spawn_cooldowns → Belohnungstabellen
 * (COMBAT_SYSTEM.md §15.2). skipTutorial sperrt characters nicht (nur gemeinsame Fremdschlüssel-Sperren).
 *
 * Läuft in der Transaktion des Kampfendes, nach der Sitzungssperre (Belohnungstabellen zuletzt):
 *  1. combat_rewards (combat_id, character_id) zuerst – PRIMARY KEY schützt: zweiter Aufruf → {alreadyDone: true}, nichts weiter;
 *  2. Gold nur mit Journalzeile character_wallet_ledger (ref = "combat:<ref>", UNIQUE) und danach character_wallets;
 *  3. EP und Stufenaufstieg nach stats.json xpCurve (höchstens CharacterStats::MAX_LEVEL);
 *  4. Freischaltungen je erreichter Stufe 2/3 (Zauber der eigenen Schule mit unlock level2/level3);
 *  5. Boss-Erstsieg: Meilenstein boss.forgotten_guardian.first (UNIQUE-Paar) und Flag guardian_defeated;
 *     spätere Bosssiege: normale Belohnung ohne Meilenstein.
 * Trainingspuppe: höchstens DUMMY_MAX_XP EP, nie Gold.
 *
 * Kampftutorial (Task 8, Spec 9.3/14.3/14.8): grantTutorial() (Sieg) und skipTutorial() (Überspringen) laufen über
 * denselben Meilenstein tutorial.combat (UNIQUE-Paar) als Tor: ZUERST das Einfügen des Meilensteins (ODKU, rowCount) – ein zweiter
 * Versuch (Wiederholung, Überspringen nach Sieg, paralleler Sieg) scheitert dort und schreibt nichts, auch keine
 * combat_rewards-Zeile. Erstabschluss: Flag tutorial.combat_done und Freischaltung Kristallschild, Lebensfunke und
 * Grundzauber der Partnerschule (Partner aus content/reactions.json); nur der Sieg gibt zusätzlich EP/Gold
 * (Gegner `tutorialReward`, Journal reason tutorial_victory). Der Meilenstein steht hier vor combat_rewards (innerhalb
 * der Belohnungstabellen): er ist das Tor; Zeilen anderer Kämpfe berührt combat_rewards ohnehin nie.
 */
final class RewardService
{
    public const DUMMY_KEY = 'training_dummy';
    public const DUMMY_MAX_XP = 2;
    public const BOSS_MILESTONE = 'boss.forgotten_guardian.first';
    public const BOSS_FLAG = 'guardian_defeated';
    public const TUTORIAL_MILESTONE = 'tutorial.combat';
    public const TUTORIAL_FLAG = 'tutorial.combat_done';

    public function __construct(
        private readonly Database $db,
        private readonly Clock $clock,
        private readonly CombatContent $content,
    ) {
    }

    /**
     * @param array<string, mixed> $enemy Gegnerdefinition aus dem Kampf-Snapshot (key, reward{xp, gold})
     * @return array{xp: int, gold: int, levelUp: ?int, unlocks: list<string>, milestones: list<string>, alreadyDone?: bool, progress?: array{before: array{level: int, xp: int, xpLevelStart: int, xpNext: int}, after: array{level: int, xp: int, xpLevelStart: int, xpNext: int}}}
     */
    public function grantVictory(int $characterId, int $combatId, string $combatRef, array $enemy, string $kind): array
    {
        if (!$this->db->pdo->inTransaction()) {
            throw new \LogicException('RewardService::grantVictory braucht die Transaktion des Kampfendes.');
        }
        $reward = is_array($enemy['reward'] ?? null) ? $enemy['reward'] : [];
        $xp = max(0, is_int($reward['xp'] ?? null) ? $reward['xp'] : 0);
        $gold = max(0, is_int($reward['gold'] ?? null) ? $reward['gold'] : 0);
        if (($enemy['key'] ?? null) === self::DUMMY_KEY) {
            $xp = min($xp, self::DUMMY_MAX_XP);
            $gold = 0;
        }
        $now = $this->clock->sql();
        $inserted = $this->db->run(
            "INSERT INTO combat_rewards (combat_id, character_id, xp, gold, unlocks, created_at) VALUES (?, ?, ?, ?, '[]', ?)
             ON DUPLICATE KEY UPDATE combat_id = combat_id",
            [$combatId, $characterId, $xp, $gold, $now],
        )->rowCount() === 1;
        if (!$inserted) {
            return ['xp' => 0, 'gold' => 0, 'levelUp' => null, 'unlocks' => [], 'milestones' => [], 'alreadyDone' => true];
        }

        $this->payGold($characterId, $gold, 'combat_victory', $combatRef);
        ['levelUp' => $levelUp, 'unlocks' => $unlocks, 'progress' => $progress] = $this->addXp($characterId, $xp);

        $milestones = [];
        if ($kind === 'boss' && $this->milestone($characterId, self::BOSS_MILESTONE, 'victory')) {
            $milestones[] = self::BOSS_MILESTONE;
            $this->flag($characterId, self::BOSS_FLAG);
        }

        $this->db->run(
            'UPDATE combat_rewards SET unlocks = ? WHERE combat_id = ? AND character_id = ?',
            [json_encode($unlocks, JSON_THROW_ON_ERROR), $combatId, $characterId],
        );
        return ['xp' => $xp, 'gold' => $gold, 'levelUp' => $levelUp, 'unlocks' => $unlocks, 'milestones' => $milestones, 'progress' => $progress];
    }

    /**
     * Sieg im Kampftutorial: beim ersten Abschluss Meilenstein (source victory) + Flag + drei Freischaltungen + EP/Gold
     * aus `tutorialReward`; danach (auch nach Überspringen) nur {alreadyDone: true} ohne jede Zeile.
     * @param array<string, mixed> $enemy Gegnerdefinition aus dem Kampf-Snapshot (key, tutorialReward{xp, gold})
     * @return array{xp: int, gold: int, levelUp: ?int, unlocks: list<string>, milestones: list<string>, progress: array{before: array{level: int, xp: int, xpLevelStart: int, xpNext: int}, after: array{level: int, xp: int, xpLevelStart: int, xpNext: int}}}|array{alreadyDone: true}
     */
    public function grantTutorial(int $characterId, int $combatId, string $combatRef, array $enemy): array
    {
        if (!$this->db->pdo->inTransaction()) {
            throw new \LogicException('RewardService::grantTutorial braucht die Transaktion des Kampfendes.');
        }
        if (!$this->milestone($characterId, self::TUTORIAL_MILESTONE, 'victory')) {
            return ['alreadyDone' => true];
        }
        $reward = is_array($enemy['tutorialReward'] ?? null) ? $enemy['tutorialReward'] : [];
        $xp = max(0, is_int($reward['xp'] ?? null) ? $reward['xp'] : 0);
        $gold = max(0, is_int($reward['gold'] ?? null) ? $reward['gold'] : 0);
        $this->db->run(
            "INSERT INTO combat_rewards (combat_id, character_id, xp, gold, unlocks, created_at) VALUES (?, ?, ?, ?, '[]', ?)",
            [$combatId, $characterId, $xp, $gold, $this->clock->sql()],
        );
        $this->payGold($characterId, $gold, 'tutorial_victory', $combatRef);
        ['levelUp' => $levelUp, 'unlocks' => $levelUnlocks, 'progress' => $progress] = $this->addXp($characterId, $xp);
        $unlocks = [...$this->completeTutorial($characterId), ...$levelUnlocks];
        $this->db->run(
            'UPDATE combat_rewards SET unlocks = ? WHERE combat_id = ? AND character_id = ?',
            [json_encode($unlocks, JSON_THROW_ON_ERROR), $combatId, $characterId],
        );
        return ['xp' => $xp, 'gold' => $gold, 'levelUp' => $levelUp, 'unlocks' => $unlocks, 'milestones' => [self::TUTORIAL_MILESTONE], 'progress' => $progress];
    }

    /**
     * Tutorial überspringen: Meilenstein (source skip) + Flag + drei Freischaltungen, keine EP, kein Gold, keine
     * combat_rewards-Zeile. null = Meilenstein besteht bereits (nichts geschrieben).
     * @return array{unlocks: list<string>}|null
     */
    public function skipTutorial(int $characterId): ?array
    {
        if (!$this->db->pdo->inTransaction()) {
            throw new \LogicException('RewardService::skipTutorial braucht eine Transaktion.');
        }
        if (!$this->milestone($characterId, self::TUTORIAL_MILESTONE, 'skip')) {
            return null;
        }
        return ['unlocks' => $this->completeTutorial($characterId)];
    }

    /**
     * Freischaltungen nach dem Tutorial (Spec 14.3): Kristallschild, Lebensfunke, Grundzauber der Partnerschule.
     * Dedupliziert (Inferno: Partner-Grundzauber = Lebensfunke).
     * @return list<string>
     */
    public function tutorialUnlocks(string $school): array
    {
        return DeckBuilder::tutorialUnlocks($school, $this->content);
    }

    /**
     * Flag tutorial.combat_done und die Tutorial-Freischaltungen (idempotente Zeilen, source tutorial).
     * @return list<string> neu freigeschaltete Zauber
     */
    private function completeTutorial(int $characterId): array
    {
        $school = (string) $this->db->scalar('SELECT school FROM characters WHERE id = ?', [$characterId]);
        $unlocks = [];
        foreach ($this->tutorialUnlocks($school) as $key) {
            if ($this->unlock($characterId, $key, 'tutorial')) {
                $unlocks[] = $key;
            }
        }
        $this->flag($characterId, self::TUTORIAL_FLAG);
        return $unlocks;
    }

    /** Gold nur mit Journalzeile (ref "combat:<ref>" UNIQUE), danach die Geldbörse. */
    private function payGold(int $characterId, int $gold, string $reason, string $combatRef): void
    {
        if ($gold <= 0) {
            return;
        }
        $now = $this->clock->sql();
        $this->db->run(
            'INSERT INTO character_wallet_ledger (character_id, delta, reason, ref, created_at) VALUES (?, ?, ?, ?, ?)',
            [$characterId, $gold, $reason, 'combat:' . $combatRef, $now],
        );
        $this->db->run(
            'INSERT INTO character_wallets (character_id, gold, updated_at) VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE gold = gold + VALUES(gold), updated_at = VALUES(updated_at)',
            [$characterId, $gold, $now],
        );
    }

    /**
     * EP gutschreiben (Charakterzeile FOR UPDATE), Stufenaufstieg nach xpCurve, Freischaltungen je erreichter Stufe.
     * @return array{levelUp: ?int, unlocks: list<string>, progress: array{before: array{level: int, xp: int, xpLevelStart: int, xpNext: int}, after: array{level: int, xp: int, xpLevelStart: int, xpNext: int}}}
     */
    private function addXp(int $characterId, int $xp): array
    {
        $char = $this->db->one('SELECT level, xp, school FROM characters WHERE id = ? FOR UPDATE', [$characterId])
            ?? throw new \UnexpectedValueException('Unbekannter Charakter: ' . $characterId);
        $oldLevel = (int) $char['level'];
        $newXp = (int) $char['xp'] + $xp;
        $newLevel = max($oldLevel, self::levelFor($newXp));
        $this->db->run('UPDATE characters SET xp = ?, level = ? WHERE id = ?', [$newXp, $newLevel, $characterId]);
        $progress = ['before' => self::progressOf($oldLevel, (int) $char['xp']), 'after' => self::progressOf($newLevel, $newXp)];

        $unlocks = [];
        for ($level = $oldLevel + 1; $level <= $newLevel; $level++) {
            foreach ($this->content->spells() as $key => $spell) {
                if ($spell['school'] === $char['school'] && $spell['unlock'] === 'level' . $level && $this->unlock($characterId, $key, 'level' . $level)) {
                    $unlocks[] = $key;
                }
            }
        }
        return ['levelUp' => $newLevel > $oldLevel ? $newLevel : null, 'unlocks' => $unlocks, 'progress' => $progress];
    }

    /**
     * Stand der Erfahrungsleiste (M3-C Task 25, Siegbildschirm): Stufe, EP und Schwellen der Stufe laut stats.json.
     * @return array{level: int, xp: int, xpLevelStart: int, xpNext: int}
     */
    public static function progressOf(int $level, int $xp): array
    {
        /** @var list<int> $curve */
        $curve = SharedData::load('stats')['xpCurve'];
        $level = max(1, min(CharacterStats::MAX_LEVEL, $level));
        $start = $curve[$level - 1] ?? 0;
        return ['level' => $level, 'xp' => max(0, $xp), 'xpLevelStart' => $start, 'xpNext' => $curve[$level] ?? $start];
    }

    /** Höchste Stufe, deren Schwelle in stats.json xpCurve erreicht ist (1 … MAX_LEVEL). */
    public static function levelFor(int $xp): int
    {
        /** @var list<int> $curve */
        $curve = SharedData::load('stats')['xpCurve'];
        $level = 1;
        foreach ($curve as $i => $threshold) {
            if ($xp >= $threshold) {
                $level = $i + 1;
            }
        }
        return min(CharacterStats::MAX_LEVEL, $level);
    }

    private function unlock(int $characterId, string $spellKey, string $source): bool
    {
        return $this->db->run(
            'INSERT INTO character_spells (character_id, spell_key, source, unlocked_at) VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE character_id = character_id',
            [$characterId, $spellKey, $source, $this->clock->sql()],
        )->rowCount() === 1;
    }

    /** Flag setzen; ein vorhandenes Flag bleibt unverändert (ODKU statt INSERT IGNORE, Fehler bleiben sichtbar). */
    private function flag(int $characterId, string $flag): void
    {
        $this->db->run(
            'INSERT INTO character_flags (character_id, flag_key, set_at) VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE character_id = character_id',
            [$characterId, $flag, $this->clock->sql()],
        );
    }

    private function milestone(int $characterId, string $key, string $source): bool
    {
        return $this->db->run(
            'INSERT INTO character_milestones (character_id, milestone_key, source, created_at) VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE character_id = character_id',
            [$characterId, $key, $source, $this->clock->sql()],
        )->rowCount() === 1;
    }
}
