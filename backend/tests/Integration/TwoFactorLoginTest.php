<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Domain\Security\Totp;

final class TwoFactorLoginTest extends DbTestCase
{
    private string $secret;

    protected function setUp(): void
    {
        parent::setUp();
        $id = $this->createAccount('staff@arcantis.test');
        $this->secret = Totp::generateSecret();
        self::connection()->run('UPDATE accounts SET totp_secret_enc = ? WHERE id = ?', [$this->app->crypto->encrypt($this->secret), $id]);
    }

    /** @param array<string, mixed> $extra */
    private function login(array $extra = []): \Arcantis\Kernel\Response
    {
        return $this->request('POST', '/api/v1/auth/login', ['email' => 'staff@arcantis.test', 'password' => 'sternenstaub42'] + $extra);
    }

    public function testCodeIsRequiredWhenSecondFactorIsConfigured(): void
    {
        $res = $this->login();
        self::assertSame(401, $res->status);
        self::assertSame('totp_required', self::body($res)['error']['code']);
        foreach ($res->cookies() as $cookie) {
            self::assertStringNotContainsString('arc_sid=', (string) $cookie, 'Ohne zweiten Faktor darf keine Sitzung entstehen.');
        }
    }

    public function testWrongCodeIsRejectedAndLogged(): void
    {
        $valid = Totp::code($this->secret, time());
        $wrong = $valid === '000000' ? '111111' : '000000';
        $res = $this->login(['totp' => $wrong]);
        self::assertSame(401, $res->status);
        self::assertSame('totp_invalid', self::body($res)['error']['code']);
        self::assertSame(1, (int) self::connection()->scalar("SELECT COUNT(*) FROM security_events WHERE event_type = 'totp_failed'"));
    }

    public function testValidCodeLogsInAndCannotBeReplayed(): void
    {
        $code = Totp::code($this->secret, time());
        $ok = $this->login(['totp' => $code]);
        self::assertSame(200, $ok->status, $ok->body);
        self::sessionCookie($ok);

        $replay = $this->login(['totp' => $code]);
        self::assertSame(401, $replay->status);
        self::assertSame('totp_invalid', self::body($replay)['error']['code']);
    }

    public function testWrongPasswordNeverRevealsSecondFactor(): void
    {
        $res = $this->request('POST', '/api/v1/auth/login', ['email' => 'staff@arcantis.test', 'password' => 'falsch-falsch-falsch']);
        self::assertSame('invalid_credentials', self::body($res)['error']['code']);
    }
}
