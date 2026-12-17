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
     * Tutorialdeck in fester Lehrreihenfolge (Ruling 25, Spec 9.3), wird im Tutorial NICHT gemischt: eigener Grundzauber,
     * Kristallschild, Lebensfunke, eigene Signatur (Leihkarte, 1×), dedupliziert, Anzahlen wie build().
     * Die ersten fünf Karten (Starthand) sind TEACHING_HEAD: Grundzauber (Schritt 1–4, zweimal), Kristallschild
     * (Schritt 5), Lebensfunke (Schritt 6), Signatur (Schritt 8) – jede Lehrkarte liegt also ab Runde 1 auf der Hand,
     * ohne Glück und ohne Tausch. Der Rest folgt reihum Grundzauber → Kristallschild → Lebensfunke.
     * Nature: Grundzauber = Lebensfunke (3 verschiedene Karten).
     * @return list<string>
     */
    public static function tutorialDeck(string $school, ?CombatContent $content = null): array
    {
        $content ??= self::defaultContent();
        $signature = self::signatureKey($content, $school);
        $basic = self::basicKey($content, $school);
        $others = array_values(array_unique([$basic, ...self::TUTORIAL_TEACHING]));
        $others = array_values(array_filter($others, static fn (string $k): bool => $k !== $signature));
        $left = array_count_values(self::fill($content, $signature, 1, $others));
        $order = [];
        $take = static function (string $key) use (&$left, &$order): void {
            if (($left[$key] ?? 0) > 0) {
                $left[$key]--;
                $order[] = $key;
            }
        };
        foreach ([$basic, $basic, self::TUTORIAL_TEACHING[0], self::TUTORIAL_TEACHING[1], $signature] as $key) {
            $take($key);
        }
        $cycle = array_values(array_unique([$basic, ...self::TUTORIAL_TEACHING]));
        while (array_sum($left) > 0) {
            foreach ($cycle as $key) {
                $take($key);
            }
            $take($signature);
        }
        return $order;
    }

    /**
     * Freischaltungen nach dem Kampftutorial (Spec 14.3): Kristallschild, Lebensfunke, Grundzauber der Partnerschule
     * (Partner aus content/reactions.json). Dedupliziert (Inferno: Partner-Grundzauber = Lebensfunke).
     * @return list<string>
     * @throws \UnexpectedValueException wenn die Schule keine Partnerschule mit Grundzauber hat
     */
    public static function tutorialUnlocks(string $school, ?CombatContent $content = null): array
    {
        $content ??= self::defaultContent();
        $partner = null;
        foreach ($content->reactions() as $reaction) {
            [$a, $b] = $reaction['pair'];
            $partner = $a === $school ? $b : ($b === $school ? $a : $partner);
        }
        $keys = self::TUTORIAL_TEACHING;
        foreach ($content->spells() as $key => $spell) {
            if ($partner !== null && $spell['school'] === $partner && $spell['unlock'] === 'level1') {
                $keys[] = $key;
                break;
            }
        }
        if (count($keys) !== count(self::TUTORIAL_TEACHING) + 1) {
            throw new \UnexpectedValueException('Keine Partnerschule mit Grundzauber für ' . $school);
        }
        return array_values(array_unique($keys));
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
