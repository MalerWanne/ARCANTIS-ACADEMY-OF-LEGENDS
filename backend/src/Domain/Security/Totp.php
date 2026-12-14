<?php

declare(strict_types=1);

namespace Arcantis\Domain\Security;

/** TOTP nach RFC 6238 (SHA1, 6 Ziffern, 30 s) – für privilegierte Accounts. */
final class Totp
{
    private const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

    public static function generateSecret(): string
    {
        $bytes = random_bytes(20);
        $bits = '';
        foreach (str_split($bytes) as $c) {
            $bits .= str_pad(decbin(ord($c)), 8, '0', STR_PAD_LEFT);
        }
        $out = '';
        foreach (str_split($bits, 5) as $chunk) {
            $out .= self::ALPHABET[(int) bindec(str_pad($chunk, 5, '0'))];
        }
        return $out;
    }

    public static function code(string $secret, int $timestamp): string
    {
        $key = self::base32Decode($secret);
        $counter = pack('N*', 0, intdiv($timestamp, 30));
        $hash = hash_hmac('sha1', $counter, $key, true);
        $offset = ord($hash[19]) & 0x0F;
        $value = ((ord($hash[$offset]) & 0x7F) << 24) | (ord($hash[$offset + 1]) << 16) | (ord($hash[$offset + 2]) << 8) | ord($hash[$offset + 3]);
        return str_pad((string) ($value % 1000000), 6, '0', STR_PAD_LEFT);
    }

    public static function verify(string $secret, string $code, int $timestamp, int $window = 1): bool
    {
        return self::matchStep($secret, $code, $timestamp, $window) !== null;
    }

    /**
     * Liefert den 30-Sekunden-Zeitschritt, zu dem der Code passt (für Wiederverwendungsschutz), sonst null.
     */
    public static function matchStep(string $secret, string $code, int $timestamp, int $window = 1): ?int
    {
        if (preg_match('/^\d{6}$/', $code) !== 1) {
            return null;
        }
        for ($i = -$window; $i <= $window; $i++) {
            $t = $timestamp + $i * 30;
            if (hash_equals(self::code($secret, $t), $code)) {
                return intdiv($t, 30);
            }
        }
        return null;
    }

    public static function uri(string $secret, string $label): string
    {
        return 'otpauth://totp/' . rawurlencode('ARCANTIS:' . $label) . '?secret=' . $secret . '&issuer=ARCANTIS';
    }

    private static function base32Decode(string $s): string
    {
        $s = strtoupper(preg_replace('/[^A-Z2-7]/i', '', $s) ?? '');
        $bits = '';
        foreach (str_split($s) as $c) {
            $pos = strpos(self::ALPHABET, $c);
            $bits .= str_pad(decbin($pos === false ? 0 : $pos), 5, '0', STR_PAD_LEFT);
        }
        $out = '';
        foreach (str_split($bits, 8) as $byte) {
            if (strlen($byte) === 8) {
                $out .= chr((int) bindec($byte));
            }
        }
        return $out;
    }
}
