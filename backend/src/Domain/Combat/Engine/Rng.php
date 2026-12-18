<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

/**
 * Deterministischer Seed-Zufall, nur Ganzzahlarithmetik, unabhängig von mt_rand/random_int.
 *
 * Verfahren: SHA-256 im Zählermodus. Block b = sha256(seedHex . ':' . b) liefert 32 Bytes = 8 Wörter zu 32 Bit.
 * Der Cursor zählt verbrauchte 32-Bit-Wörter; fromSeed(seed, cursor) setzt die Folge exakt fort.
 * Bereichsziehung ohne Modulo-Verzerrung per Rejection Sampling (Wörter ≥ größtes Vielfaches der Spanne werden verworfen;
 * verworfene Wörter zählen als verbraucht). Mischen: Fisher–Yates von hinten.
 */
final class Rng
{
    private const WORD_LIMIT = 4294967296; // 2^32

    private string $blockCache = '';
    private int $blockIndex = -1;

    private function __construct(private readonly string $seedHex, private int $cursor)
    {
    }

    public static function fromSeed(string $seedHex, int $cursor = 0): self
    {
        if ($seedHex === '' || !ctype_xdigit($seedHex)) {
            throw new \InvalidArgumentException('Seed muss ein Hex-String sein');
        }
        if ($cursor < 0) {
            throw new \InvalidArgumentException('Cursor darf nicht negativ sein');
        }
        return new self(strtolower($seedHex), $cursor);
    }

    public function cursor(): int
    {
        return $this->cursor;
    }

    /** Gleichverteilte Ganzzahl in [min, max] (beide inklusive). */
    public function int(int $min, int $max): int
    {
        if ($max < $min) {
            throw new \InvalidArgumentException('max < min');
        }
        $range = $max - $min + 1;
        if ($range > self::WORD_LIMIT) {
            throw new \InvalidArgumentException('Spanne zu groß');
        }
        if ($range === 1) {
            return $min;
        }
        $limit = intdiv(self::WORD_LIMIT, $range) * $range;
        do {
            $word = $this->word();
        } while ($word >= $limit);
        return $min + $word % $range;
    }

    /**
     * Wurf 1–100 ≤ pct; zieht immer (auch bei 0 oder 100), damit die Folge stabil bleibt. Eine Ziehung = ein Aufruf von
     * int(1, 100); sie verbraucht in aller Regel genau ein 32-Bit-Wort, beim Verwerfen im Rejection Sampling
     * (Wahrscheinlichkeit ≈ 2·10⁻⁸ je Wort) mehr. Die Determinismus-Garantie gilt trotzdem: gleicher Seed und Cursor →
     * gleiche Folge.
     */
    public function chance(int $pct): bool
    {
        return $this->int(1, 100) <= $pct;
    }

    /**
     * @template T
     * @param array<array-key, T> $list
     * @return list<T>
     */
    public function shuffle(array $list): array
    {
        $out = array_values($list);
        for ($i = count($out) - 1; $i > 0; $i--) {
            $j = $this->int(0, $i);
            [$out[$i], $out[$j]] = [$out[$j], $out[$i]];
        }
        return array_values($out);
    }

    private function word(): int
    {
        $block = intdiv($this->cursor, 8);
        if ($block !== $this->blockIndex) {
            $this->blockCache = hash('sha256', $this->seedHex . ':' . $block, true);
            $this->blockIndex = $block;
        }
        $offset = ($this->cursor % 8) * 4;
        $this->cursor++;
        /** @var array{1: int} $u */
        $u = unpack('N', $this->blockCache, $offset);
        return $u[1];
    }
}
