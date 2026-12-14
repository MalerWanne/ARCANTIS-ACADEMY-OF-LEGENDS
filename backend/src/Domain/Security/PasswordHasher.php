<?php

declare(strict_types=1);

namespace Arcantis\Domain\Security;

final class PasswordHasher
{
    public function hash(string $password): string
    {
        if (defined('PASSWORD_ARGON2ID')) {
            return password_hash($password, PASSWORD_ARGON2ID);
        }
        return password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]);
    }

    public function verify(string $password, string $hash): bool
    {
        return password_verify($password, $hash);
    }

    public function needsRehash(string $hash): bool
    {
        return defined('PASSWORD_ARGON2ID') ? password_needs_rehash($hash, PASSWORD_ARGON2ID) : password_needs_rehash($hash, PASSWORD_BCRYPT, ['cost' => 12]);
    }

    /** Liefert eine deutsche Fehlermeldung oder null, wenn das Passwort akzeptabel ist. */
    public static function policyError(string $password): ?string
    {
        $len = mb_strlen($password);
        if ($len < 10) {
            return 'Das Passwort muss mindestens 10 Zeichen lang sein.';
        }
        if ($len > 128) {
            return 'Das Passwort darf höchstens 128 Zeichen lang sein.';
        }
        if (preg_match('/^(.)\1+$/u', $password) === 1) {
            return 'Das Passwort ist zu einfach.';
        }
        return null;
    }
}
