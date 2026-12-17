<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat;

use Arcantis\Domain\Character\CharacterStats;
use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\Content\SharedData;
use Arcantis\Infra\Clock;
use Arcantis\Infra\Database;

/**
 * Siegbelohnung genau einmal (Spec 14.5/14.8). Nur CombatService hält eine Referenz (Test per Quelltextsuche); die
 * Recovery (Task 11) beendet Kämpfe ohne diesen Dienst.
 *
 * Läuft in der Transaktion des Kampfendes, nach der Sitzungssperre (Belohnungstabellen zuletzt):
 *  1. combat_rewards (combat_id, character_id) zuerst – PRIMARY KEY schützt: zweiter Aufruf → {alreadyDone: true}, nichts weiter;
 *  2. Gold nur mit Journalzeile character_wallet_ledger (ref = "combat:<ref>", UNIQUE) und danach character_wallets;
 *  3. EP und Stufenaufstieg nach stats.json xpCurve (höchstens CharacterStats::MAX_LEVEL);
 *  4. Freischaltungen je erreichter Stufe 2/3 (Zauber der eigenen Schule mit unlock level2/level3);
 *  5. Boss-Erstsieg: Meilenstein boss.forgotten_guardian.first (UNIQUE-Paar) und Flag guardian_defeated;
 *     spätere Bosssiege: normale Belohnung ohne Meilenstein.
 * Trainingspuppe: höchstens DUMMY_MAX_XP EP, nie Gold.
 */
final class RewardService
{
    public const DUMMY_KEY = 'training_dummy';
    public const DUMMY_MAX_XP = 2;
    public const BOSS_MILESTONE = 'boss.forgotten_guardian.first';
    public const BOSS_FLAG = 'guardian_defeated';

    public function __construct(
        private readonly Database $db,
        private readonly Clock $clock,
        private readonly CombatContent $content,
    ) {
    }

    /**
     * @param array<string, mixed> $enemy Gegnerdefinition aus dem Kampf-Snapshot (key, reward{xp, gold})
     * @return array{xp: int, gold: int, levelUp: ?int, unlocks: list<string>, milestones: list<string>, alreadyDone?: bool}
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
            "INSERT IGNORE INTO combat_rewards (combat_id, character_id, xp, gold, unlocks, created_at) VALUES (?, ?, ?, ?, '[]', ?)",
            [$combatId, $characterId, $xp, $gold, $now],
        )->rowCount() === 1;
        if (!$inserted) {
            return ['xp' => 0, 'gold' => 0, 'levelUp' => null, 'unlocks' => [], 'milestones' => [], 'alreadyDone' => true];
        }

        if ($gold > 0) {
            $this->db->run(
                "INSERT INTO character_wallet_ledger (character_id, delta, reason, ref, created_at) VALUES (?, ?, 'combat_victory', ?, ?)",
                [$characterId, $gold, 'combat:' . $combatRef, $now],
            );
            $this->db->run(
                'INSERT INTO character_wallets (character_id, gold, updated_at) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE gold = gold + VALUES(gold), updated_at = VALUES(updated_at)',
                [$characterId, $gold, $now],
            );
        }

        $char = $this->db->one('SELECT level, xp, school FROM characters WHERE id = ? FOR UPDATE', [$characterId])
            ?? throw new \UnexpectedValueException('Unbekannter Charakter: ' . $characterId);
        $oldLevel = (int) $char['level'];
        $newXp = (int) $char['xp'] + $xp;
        $newLevel = max($oldLevel, self::levelFor($newXp));
        $this->db->run('UPDATE characters SET xp = ?, level = ? WHERE id = ?', [$newXp, $newLevel, $characterId]);

        $unlocks = [];
        for ($level = $oldLevel + 1; $level <= $newLevel; $level++) {
            foreach ($this->content->spells() as $key => $spell) {
                if ($spell['school'] === $char['school'] && $spell['unlock'] === 'level' . $level && $this->unlock($characterId, $key, 'level' . $level)) {
                    $unlocks[] = $key;
                }
            }
        }

        $milestones = [];
        if ($kind === 'boss' && $this->milestone($characterId, self::BOSS_MILESTONE, 'victory')) {
            $milestones[] = self::BOSS_MILESTONE;
            $this->db->run('INSERT IGNORE INTO character_flags (character_id, flag_key, set_at) VALUES (?, ?, ?)', [$characterId, self::BOSS_FLAG, $now]);
        }

        $this->db->run(
            'UPDATE combat_rewards SET unlocks = ? WHERE combat_id = ? AND character_id = ?',
            [json_encode($unlocks, JSON_THROW_ON_ERROR), $combatId, $characterId],
        );
        return ['xp' => $xp, 'gold' => $gold, 'levelUp' => $newLevel > $oldLevel ? $newLevel : null, 'unlocks' => $unlocks, 'milestones' => $milestones];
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
            'INSERT IGNORE INTO character_spells (character_id, spell_key, source, unlocked_at) VALUES (?, ?, ?, ?)',
            [$characterId, $spellKey, $source, $this->clock->sql()],
        )->rowCount() === 1;
    }

    private function milestone(int $characterId, string $key, string $source): bool
    {
        return $this->db->run(
            'INSERT IGNORE INTO character_milestones (character_id, milestone_key, source, created_at) VALUES (?, ?, ?, ?)',
            [$characterId, $key, $source, $this->clock->sql()],
        )->rowCount() === 1;
    }
}
