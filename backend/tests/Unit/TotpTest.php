<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit;

use Arcantis\Domain\Security\Totp;
use PHPUnit\Framework\TestCase;

final class TotpTest extends TestCase
{
    // RFC 6238 Anhang B, SHA1-Geheimnis "12345678901234567890" (Base32: GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ)
    private const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

    public function testRfcVectors(): void
    {
        self::assertSame('287082', Totp::code(self::SECRET, 59));
        self::assertSame('081804', Totp::code(self::SECRET, 1111111109));
        self::assertSame('005924', Totp::code(self::SECRET, 1234567890));
    }

    public function testVerifyAcceptsAdjacentWindowOnly(): void
    {
        self::assertTrue(Totp::verify(self::SECRET, '287082', 59 + 30));
        self::assertFalse(Totp::verify(self::SECRET, '287082', 59 + 120));
        self::assertFalse(Totp::verify(self::SECRET, 'abc', 59));
    }

    public function testGeneratedSecretIsBase32(): void
    {
        self::assertMatchesRegularExpression('/^[A-Z2-7]{32}$/', Totp::generateSecret());
    }
}
