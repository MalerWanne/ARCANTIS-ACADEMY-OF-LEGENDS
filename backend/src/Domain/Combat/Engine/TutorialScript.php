<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

/**
 * Lehrskript der Arkanen Trainingspuppe im Kampftutorial (Spec 9.3): dieselbe Engine und dieselben Regeln wie die
 * Gegner-KI (nur Handkarten, bezahlbar, gültiges Ziel), aber ein fester Ablauf ohne Zufall:
 *
 * | Schritt | Runde | Puppe                                                       | Lehrziel des Spielers        |
 * |---------|-------|-------------------------------------------------------------|------------------------------|
 * | 0       | 1     | setzt aus (harmlos)                                         | Karte/Ziel wählen, angreifen |
 * | 1       | 2     | Polsterstoß (5 Schaden, harmlos)                            | Essenz verstehen             |
 * | 2       | 3     | setzt aus und kündigt Wuchtschlag für die Folgerunde an     | Schützen (Kristallschild)    |
 * | 3       | 4     | Wuchtschlag (30 Schaden)                                    | Schild fängt ihn ab          |
 * | 4+      | 5…    | schwach: in geraden Runden Polsterstoß, sonst Aussetzen     | Heilen, Ansparen, Signatur   |
 *
 * Fehlt die Skriptkarte auf der Hand oder ist sie nicht bezahlbar, setzt die Puppe regelkonform aus. Die Puppe nutzt
 * dafür `tutorialDeck` (feste Reihenfolge, ungemischt; Task 7 baut so das Deck). Zustand: `BattleState::tutorial`
 * Schlüssel `step` (int) und `announced` (Karten-ID des angekündigten Schlags); andere Schlüssel bleiben unberührt.
 * Einmal je Runde aufrufen; der Schritt rückt bei jedem Aufruf vor. $rng wird nie benutzt (Ablauf seed-unabhängig).
 */
final class TutorialScript
{
    public const TAP = 'enemy.training_dummy.polsterstoss';
    public const STRIKE = 'enemy.training_dummy.wuchtschlag';

    /**
     * @return array{action: 'cast'|'pass', card?: string, target?: int, announce?: array{spell: string, round: int}}
     */
    public static function choose(BattleState $s, int $slot, Rng $rng): array
    {
        $me = StatusEngine::participant($s, $slot);
        $tutorial = $s->tutorial ?? [];
        $step = is_int($tutorial['step'] ?? null) ? $tutorial['step'] : 0;
        $tutorial['step'] = $step + 1;
        $result = ['action' => 'pass'];
        if (!$me->defeated) {
            switch ($step) {
                case 0:
                    break;
                case 1:
                    $result = self::cast($s, $me, self::TAP, null);
                    break;
                case 2:
                    $gain = $s->snapshot['combat']['essence']['perRound'] ?? null;
                    $card = self::playable($s, $me, self::STRIKE, is_int($gain) ? $gain : 0);
                    if ($card !== null) {
                        $tutorial['announced'] = $card;
                        $result['announce'] = ['spell' => self::STRIKE, 'round' => $s->round + 1];
                    }
                    break;
                case 3:
                    $announced = is_string($tutorial['announced'] ?? null) ? $tutorial['announced'] : null;
                    unset($tutorial['announced']);
                    $result = self::cast($s, $me, self::STRIKE, $announced);
                    break;
                default:
                    $result = $s->round % 2 === 0 ? self::cast($s, $me, self::TAP, null) : $result;
            }
        }
        $s->tutorial = $tutorial;
        return $result;
    }

    /** @return array{action: 'cast'|'pass', card?: string, target?: int} */
    private static function cast(BattleState $s, Participant $me, string $spell, ?string $cardId): array
    {
        $card = self::playable($s, $me, $spell, 0, $cardId);
        $target = EffectEngine::livingOpponents($s, $me)[0] ?? null;
        if ($card === null || $target === null) {
            return ['action' => 'pass'];
        }
        return ['action' => 'cast', 'card' => $card, 'target' => $target];
    }

    /**
     * Erste Handkarte mit diesem Zauber, die mit Essenz + $extraEssence (Zuwachs bis zur Folgerunde) bezahlbar ist.
     */
    private static function playable(BattleState $s, Participant $me, string $spell, int $extraEssence, ?string $cardId = null): ?string
    {
        $def = $s->snapshot['spells'][$spell] ?? null;
        $cost = is_array($def) && is_array($def['cost'] ?? null) ? $def['cost'] : null;
        if ($cost === null) {
            throw new CorruptStateException('Tutorialkarte nicht im Snapshot: ' . $spell);
        }
        $essence = is_int($cost['essence'] ?? null) ? $cost['essence'] : 0;
        $mana = is_int($cost['mana'] ?? null) ? $cost['mana'] : 0;
        if ($essence > $me->essence + $extraEssence || $mana > $me->mana) {
            return null;
        }
        foreach ($me->hand as $card) {
            if ($card['spell'] === $spell && ($cardId === null || $card['id'] === $cardId)) {
                return $card['id'];
            }
        }
        return null;
    }
}
