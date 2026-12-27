<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\CombatEngine;
use Arcantis\Domain\Combat\Engine\DeckBuilder;
use Arcantis\Domain\Combat\Engine\RoundResolver;
use PHPUnit\Framework\TestCase;

/**
 * Seed von e2e/battle-boss.spec.ts (M3-C Task 24): ein echter Bosskampf gegen „The Forgotten Guardian“ am Bossspawn des
 * Testinhalts (backend/tests/Support/fixtures/content-gate, gate_forgotten_guardian; Ruling 4: nur Testinhalt, der Boss
 * ist in der Welt erst ab M3-D erreichbar). Chronos-Figur der Stufe 5 mit Zeitimpuls, Zeitgefängnis und Zerbrochene
 * Ewigkeit. Strategie wie im Browser: Kündigt die letzte Antwort das Urteil an (announce mit inRounds) und hat das Urteil
 * schon einmal zugeschlagen, zuerst Zeitgefängnis (Betäubung bricht das Urteil ab); sonst nach Vorrang Zerbrochene
 * Ewigkeit, Zeitimpuls, Zeitgefängnis – die erste wirkbare Karte (genug Essenz und Mana, wie cardRules.ts). Ziel des
 * Zeitimpulses: der erste stehende Kristall, sonst der Boss; Selbstzauber auf sich, sonst Aussetzen.
 * Geprüft wird, dass der Kampf alle drei Phasen zeigt (Runenschild absorbiert, Kristalle erscheinen und fallen, Urteil
 * angekündigt, geschlagen und einmal durch Betäubung abgebrochen) und mit dem Sieg endet – eine Balanceänderung fällt
 * hier auf statt erst im langen Browserlauf. Seed = sha256("boss:chronos:<n>").
 */
final class BossStagingFixtureTest extends TestCase
{
    public const SCHOOL = 'chronos';
    public const LEVEL = 5;
    public const N = 28;
    public const SPELLS = ['chronos.zeitimpuls', 'chronos.zeitgefaengnis', 'chronos.zerbrochene_ewigkeit'];
    public const PRIORITY = ['chronos.zerbrochene_ewigkeit', 'chronos.zeitimpuls', 'chronos.zeitgefaengnis'];
    public const STUN = 'chronos.zeitgefaengnis';
    public const CRYSTAL_SPELL = 'chronos.zeitimpuls';
    public const JUDGEMENT = 'enemy.forgotten_guardian.urteil_der_ewigkeit';

    public function testSeedShowsAllThreePhasesAndEndsInVictory(): void
    {
        $root = dirname(__DIR__, 4);
        $c = CombatContent::load($root . '/backend/tests/Support/fixtures/content-gate', $root . '/shared/data');
        $deck = DeckBuilder::build(self::SCHOOL, self::LEVEL, self::SPELLS, false, $c);
        $created = CombatEngine::create('boss', [['characterId' => 1, 'name' => 'Boss', 'school' => self::SCHOOL, 'level' => self::LEVEL, 'deck' => $deck]],
            [['enemyKey' => 'forgotten_guardian']], $c, hash('sha256', 'boss:' . self::SCHOOL . ':' . self::N), 0);
        $s = $created['state'];
        $last = $created['events'];
        $seen = ['phase2' => 0, 'phase3' => 0, 'summon' => 0, 'crystalDown' => 0, 'absorb' => 0, 'announce' => 0, 'strike' => 0, 'cancel' => 0, 'shieldAnnounce' => 0];
        $struck = 0;
        foreach ($last as $e) {
            if ($e['type'] === 'announce' && ($e['payload']['mechanic'] ?? null) === 'rune_shield') {
                $seen['shieldAnnounce']++;
            }
        }
        for ($i = 0; $i < 30 && CombatEngine::result($s) === null; $i++) {
            $last = CombatEngine::act($s, 0, self::choose($s, $c, $last, $struck), 0);
            foreach ($last as $e) {
                $p = $e['payload'];
                match ($e['type']) {
                    'phase_change' => $seen[($p['to'] ?? 0) === 3 ? 'phase3' : 'phase2']++,
                    'summon' => $seen['summon']++,
                    'absorb' => ($p['key'] ?? null) === 'rune_shield' ? $seen['absorb']++ : null,
                    'announce' => isset($p['inRounds']) ? $seen['announce']++ : (($p['mechanic'] ?? null) === 'rune_shield' ? $seen['shieldAnnounce']++ : null),
                    'announce_cancel' => ($p['reason'] ?? null) === 'stunned' ? $seen['cancel']++ : null,
                    'cast' => ($p['spell'] ?? null) === self::JUDGEMENT ? $seen['strike']++ : null,
                    'defeat' => ($p['slot'] ?? 0) >= 2 && ($p['by'] ?? null) === 0 ? $seen['crystalDown']++ : null,
                    default => null,
                };
                if ($e['type'] === 'cast' && ($p['spell'] ?? null) === self::JUDGEMENT) {
                    $struck++;
                }
            }
        }
        self::assertSame('victory', CombatEngine::result($s));
        self::assertSame(16, $s->round);
        self::assertGreaterThan(0, $s->participants[0]->hp);
        self::assertSame(3, $s->boss['phase'] ?? null);
        self::assertSame(1, $seen['phase2']);
        self::assertSame(1, $seen['phase3']);
        self::assertSame(2, $seen['summon']);
        self::assertSame(2, $seen['crystalDown'], 'beide Kristalle fallen durch den Zeitimpuls');
        self::assertGreaterThanOrEqual(1, $seen['absorb'], 'Runenschild absorbiert');
        self::assertGreaterThanOrEqual(2, $seen['shieldAnnounce'], 'Schildschule wechselt');
        self::assertGreaterThanOrEqual(2, $seen['announce'], 'Urteil angekündigt');
        self::assertGreaterThanOrEqual(1, $seen['strike'], 'Urteil geschlagen');
        self::assertSame(1, $seen['cancel'], 'Urteil durch Betäubung abgebrochen');
    }

    /**
     * @param list<array{seq: int, round: int, type: string, payload: array<string, mixed>}> $last
     * @return array{action: string, cardInstance?: string, targetSlot?: int|null}
     */
    private static function choose(BattleState $s, CombatContent $c, array $last, int $struck): array
    {
        $announced = false;
        foreach ($last as $e) {
            if ($e['type'] === 'announce' && isset($e['payload']['inRounds'])) {
                $announced = true;
            }
        }
        $order = $announced && $struck >= 1 ? [self::STUN, ...self::PRIORITY] : self::PRIORITY;
        $p = $s->participants[0];
        foreach ($order as $spell) {
            foreach ($p->hand as $h) {
                if ($h['spell'] !== $spell) {
                    continue;
                }
                [$essence, $mana] = RoundResolver::cost($c->spell($spell));
                if ($p->essence < $essence || $p->mana < $mana) {
                    continue 2;
                }
                $target = $c->spell($spell)['target'] ?? '';
                if ($target === 'enemy') {
                    $slot = 1;
                    if ($spell === self::CRYSTAL_SPELL) {
                        foreach (is_array($s->boss['crystals'] ?? null) ? $s->boss['crystals'] : [] as $cs) {
                            if (is_int($cs) && !$s->participants[$cs]->defeated) {
                                $slot = $cs;
                                break;
                            }
                        }
                    }
                } else {
                    $slot = $target === 'all_enemies' ? null : 0;
                }
                return ['action' => 'cast', 'cardInstance' => $h['id'], 'targetSlot' => $slot];
            }
        }
        return ['action' => 'pass'];
    }
}
