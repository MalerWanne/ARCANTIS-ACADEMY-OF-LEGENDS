<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

use Arcantis\Domain\Combat\Content\CombatContent;

/**
 * Baut 12-Karten-Decks aus freigeschalteten Zaubern. Signaturzauber (Tag `signature`) 1×, mit bossFirstWin 2×;
 * die übrigen Plätze werden gleichmäßig auf die anderen freigeschalteten Schlüssel verteilt, ein Rest geht je
 * einmal zusätzlich an die in sortierter Schlüsselreihenfolge ersten. Ausgabe stabil sortiert.
 * Welche Zauber freigeschaltet sind, entscheidet allein `$unlockedSpellKeys` (Kristallschild/Lebensfunke/Partner-Grundzauber
 * kommen nach dem Tutorial dort an); `$level` dient nur der Dokumentation des Aufrufs.
 */
final class DeckBuilder
{
    /** Lehrkarten des Kampftutorials (Spec 14.3), Schule-unabhängig. */
    public const TUTORIAL_TEACHING = ['frost.kristallschild', 'nature.lebensfunke'];

    /**
     * @param list<string> $unlockedSpellKeys
     * @return list<string>
     * @throws \InvalidArgumentException wenn kein nutzbarer Nicht-Signaturzauber freigeschaltet ist
     */
    public static function build(string $school, int $level, array $unlockedSpellKeys, bool $bossFirstWin, ?CombatContent $content = null): array
    {
        $content ??= self::defaultContent();
        $signature = self::signatureKey($content, $school);
        $unlocked = array_flip($unlockedSpellKeys);
        $others = [];
        foreach ($unlocked as $key => $_) {
            $key = (string) $key;
            if ($key === $signature || !isset($content->spells()[$key]) || self::isSignature($content, $key)) {
                continue;
            }
            $others[] = $key;
        }
        $copies = isset($unlocked[$signature]) ? ($bossFirstWin ? 2 : 1) : 0;
        return self::fill($content, $signature, $copies, $others);
    }

    /**
     * Tutorialdeck: eigener Grundzauber, Kristallschild, Lebensfunke, eigene Signatur (Leihkarte), dedupliziert.
     * @return list<string>
     */
    public static function tutorialDeck(string $school, ?CombatContent $content = null): array
    {
        $content ??= self::defaultContent();
        $signature = self::signatureKey($content, $school);
        $others = array_values(array_unique([self::basicKey($content, $school), ...self::TUTORIAL_TEACHING]));
        $others = array_values(array_filter($others, static fn (string $k): bool => $k !== $signature));
        return self::fill($content, $signature, 1, $others);
    }

    /**
     * @param list<string> $others
     * @return list<string>
     */
    private static function fill(CombatContent $content, string $signature, int $signatureCopies, array $others): array
    {
        $size = self::deckSize($content);
        sort($others);
        $others = array_values(array_unique($others));
        if ($others === []) {
            throw new \InvalidArgumentException('Kein nutzbarer freigeschalteter Zauber für das Deck');
        }
        $slots = $size - $signatureCopies;
        $n = count($others);
        $base = intdiv($slots, $n);
        $rest = $slots % $n;
        $deck = array_fill(0, $signatureCopies, $signature);
        foreach ($others as $i => $key) {
            for ($c = 0, $count = $base + ($i < $rest ? 1 : 0); $c < $count; $c++) {
                $deck[] = $key;
            }
        }
        sort($deck);
        return $deck;
    }

    private static function deckSize(CombatContent $content): int
    {
        $size = $content->config()['deckSize'] ?? 12;
        return is_int($size) && $size > 0 ? $size : 12;
    }

    private static function isSignature(CombatContent $content, string $key): bool
    {
        return in_array('signature', $content->spell($key)['tags'], true);
    }

    private static function signatureKey(CombatContent $content, string $school): string
    {
        foreach ($content->spells() as $key => $spell) {
            if ($spell['school'] === $school && in_array('signature', $spell['tags'], true)) {
                return $key;
            }
        }
        throw new \InvalidArgumentException('Unbekannte Schule: ' . $school);
    }

    private static function basicKey(CombatContent $content, string $school): string
    {
        foreach ($content->spells() as $key => $spell) {
            if ($spell['school'] === $school && $spell['unlock'] === 'level1') {
                return $key;
            }
        }
        throw new \InvalidArgumentException('Unbekannte Schule: ' . $school);
    }

    private static function defaultContent(): CombatContent
    {
        static $cache = null;
        $root = dirname(__DIR__, 5);
        return $cache ??= CombatContent::load($root . '/content', $root . '/shared/data');
    }
}
