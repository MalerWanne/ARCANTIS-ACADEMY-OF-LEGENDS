<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

/** @internal Strenge Feldleser für BattleState::fromArray / Participant::fromArray. */
final class Fields
{
    /** @param array<mixed> $a */
    public static function int(array $a, string $key, int $min = 0, ?int $max = null): int
    {
        $v = $a[$key] ?? null;
        if (!is_int($v) || $v < $min || ($max !== null && $v > $max)) {
            throw new CorruptStateException('Feld ungültig: ' . $key);
        }
        return $v;
    }

    /** @param array<mixed> $a */
    public static function str(array $a, string $key): string
    {
        $v = $a[$key] ?? null;
        if (!is_string($v) || $v === '') {
            throw new CorruptStateException('Feld ungültig: ' . $key);
        }
        return $v;
    }

    /** @param array<mixed> $a */
    public static function optStr(array $a, string $key): ?string
    {
        if (!array_key_exists($key, $a)) {
            throw new CorruptStateException('Feld fehlt: ' . $key);
        }
        return $a[$key] === null ? null : self::str($a, $key);
    }

    /** @param array<mixed> $a */
    public static function optInt(array $a, string $key): ?int
    {
        if (!array_key_exists($key, $a)) {
            throw new CorruptStateException('Feld fehlt: ' . $key);
        }
        return $a[$key] === null ? null : self::int($a, $key);
    }

    /** @param array<mixed> $a */
    public static function bool(array $a, string $key): bool
    {
        $v = $a[$key] ?? null;
        if (!is_bool($v)) {
            throw new CorruptStateException('Feld ungültig: ' . $key);
        }
        return $v;
    }

    /**
     * @param array<mixed> $a
     * @return array<mixed>
     */
    public static function arr(array $a, string $key): array
    {
        $v = $a[$key] ?? null;
        if (!is_array($v)) {
            throw new CorruptStateException('Feld ungültig: ' . $key);
        }
        return $v;
    }

    /**
     * @param array<mixed> $a
     * @return array<mixed>|null
     */
    public static function optArr(array $a, string $key): ?array
    {
        if (!array_key_exists($key, $a)) {
            throw new CorruptStateException('Feld fehlt: ' . $key);
        }
        return $a[$key] === null ? null : self::arr($a, $key);
    }
}
