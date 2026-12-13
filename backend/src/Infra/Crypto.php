<?php

declare(strict_types=1);

namespace Arcantis\Infra;

/** Zufall, Hashing und symmetrische Verschlüsselung (libsodium). */
final class Crypto
{
    public function __construct(private readonly string $appKey)
    {
        if (strlen($appKey) !== SODIUM_CRYPTO_SECRETBOX_KEYBYTES) {
            throw new \RuntimeException('app.key muss 32 Byte lang sein (base64 in config).');
        }
    }

    public static function fromBase64(string $key): self
    {
        $raw = base64_decode($key, true);
        return new self($raw === false ? '' : $raw);
    }

    /** @param int<1, max> $bytes */
    public static function token(int $bytes = 32): string
    {
        return rtrim(strtr(base64_encode(random_bytes($bytes)), '+/', '-_'), '=');
    }

    public function hmac(string $data): string
    {
        return hash_hmac('sha256', $data, $this->appKey);
    }

    public function encrypt(string $plain): string
    {
        $nonce = random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
        return base64_encode($nonce . sodium_crypto_secretbox($plain, $nonce, $this->appKey));
    }

    public function decrypt(string $encoded): ?string
    {
        $raw = base64_decode($encoded, true);
        if ($raw === false || strlen($raw) <= SODIUM_CRYPTO_SECRETBOX_NONCEBYTES) {
            return null;
        }
        $nonce = substr($raw, 0, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
        $plain = sodium_crypto_secretbox_open(substr($raw, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES), $nonce, $this->appKey);
        return $plain === false ? null : $plain;
    }
}
