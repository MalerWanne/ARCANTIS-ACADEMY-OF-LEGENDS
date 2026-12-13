<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit;

use Arcantis\Domain\Security\PasswordHasher;
use PHPUnit\Framework\TestCase;

final class PasswordPolicyTest extends TestCase
{
    public function testPolicy(): void
    {
        self::assertNotNull(PasswordHasher::policyError('kurz'));
        self::assertNotNull(PasswordHasher::policyError(str_repeat('a', 12)));
        self::assertNotNull(PasswordHasher::policyError(str_repeat('ab', 70)));
        self::assertNull(PasswordHasher::policyError('Sternenstaub-42'));
    }

    public function testHashVerify(): void
    {
        $h = new PasswordHasher();
        $hash = $h->hash('Sternenstaub-42');
        self::assertTrue($h->verify('Sternenstaub-42', $hash));
        self::assertFalse($h->verify('sternenstaub-42', $hash));
        self::assertStringStartsWith('$argon2id$', $hash);
    }
}
