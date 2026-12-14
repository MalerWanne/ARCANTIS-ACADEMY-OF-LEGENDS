<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Tests\Support\FakeClock;

final class AuthApiTest extends DbTestCase
{
    public function testRegisterLoginMeLogout(): void
    {
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => 'Neu@Arcantis.test', 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        self::assertSame(200, $res->status, $res->body);
        $sid = self::sessionCookie($res);
        self::assertStringContainsString('HttpOnly', implode(';', $res->cookies()));
        self::assertSame('Spieler', self::body($res)['data']['account']['rank']['name']);
        self::assertSame('neu@arcantis.test', self::body($res)['data']['account']['email']);

        $me = $this->request('GET', '/api/v1/auth/me', null, ['arc_sid' => $sid]);
        self::assertSame(200, $me->status);

        $out = $this->request('POST', '/api/v1/auth/logout', null, ['arc_sid' => $sid]);
        self::assertSame(200, $out->status);
        self::assertSame(401, $this->request('GET', '/api/v1/auth/me', null, ['arc_sid' => $sid])->status);
    }

    public function testSessionTokenIsStoredOnlyHashed(): void
    {
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => 'a@arcantis.test', 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        $sid = self::sessionCookie($res);
        self::assertNull(self::connection()->scalar('SELECT id FROM account_sessions WHERE token_hash = ?', [$sid]));
        self::assertSame(1, (int) self::connection()->scalar('SELECT COUNT(*) FROM account_sessions'));
    }

    public function testValidationErrors(): void
    {
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => 'kaputt', 'password' => 'kurz', 'acceptTerms' => false]);
        self::assertSame(400, $res->status);
        self::assertSame(['email', 'password', 'terms'], array_keys(self::body($res)['error']['details']));
    }

    public function testDuplicateEmailGivesNeutralError(): void
    {
        $this->createAccount('dup@arcantis.test');
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => 'DUP@arcantis.test', 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        self::assertSame(400, $res->status);
        self::assertStringNotContainsString('existiert', $res->body);
    }

    public function testWrongPasswordAndUnknownAccountLookIdentical(): void
    {
        $this->createAccount('known@arcantis.test');
        $a = $this->request('POST', '/api/v1/auth/login', ['email' => 'known@arcantis.test', 'password' => 'falschfalsch']);
        $b = $this->request('POST', '/api/v1/auth/login', ['email' => 'unknown@arcantis.test', 'password' => 'falschfalsch']);
        self::assertSame(401, $a->status);
        self::assertSame($a->body, $b->body);
        self::assertSame(2, (int) self::connection()->scalar("SELECT COUNT(*) FROM security_events WHERE event_type = 'login_failed'"));
    }

    public function testLoginIsRateLimitedPerEmail(): void
    {
        $this->createAccount('target@arcantis.test');
        $statuses = [];
        for ($i = 0; $i < 10; $i++) {
            $statuses[] = $this->request('POST', '/api/v1/auth/login', ['email' => 'target@arcantis.test', 'password' => 'falschfalsch'])->status;
        }
        self::assertContains(429, $statuses);
        self::assertSame(401, $statuses[0]);
    }

    public function testRegistrationIsRateLimitedPerIpFivePerHour(): void
    {
        $this->app = $this->makeApp($clock = new FakeClock());
        $clock->alignToWindow(3600); // nie über eine Stundengrenze
        $statuses = [];
        for ($i = 1; $i <= 6; $i++) {
            $statuses[] = $this->request('POST', '/api/v1/auth/register', ['email' => "neu{$i}@arcantis.test", 'password' => 'sternenstaub42', 'acceptTerms' => true])->status;
        }
        self::assertSame([200, 200, 200, 200, 200, 429], $statuses);
        self::assertSame(5, (int) self::connection()->scalar('SELECT COUNT(*) FROM accounts'));
        // Nach Ablauf der Stunde geht es wieder.
        $clock->advance(3600);
        self::assertSame(200, $this->request('POST', '/api/v1/auth/register', ['email' => 'neu7@arcantis.test', 'password' => 'sternenstaub42', 'acceptTerms' => true])->status);
    }

    public function testCsrfIsRequiredForWrites(): void
    {
        $res = $this->request('POST', '/api/v1/auth/login', ['email' => 'x@arcantis.test', 'password' => 'y'], [], false);
        self::assertSame(403, $res->status);
        self::assertSame('csrf_invalid', self::body($res)['error']['code']);
    }

    public function testForeignOriginIsRejected(): void
    {
        $res = $this->request('POST', '/api/v1/auth/login', ['email' => 'x@arcantis.test', 'password' => 'y'], [], true, 'https://evil.example');
        self::assertSame(403, $res->status);
        self::assertSame('csrf_origin', self::body($res)['error']['code']);
    }

    public function testBannedAccountCannotLoginAndSessionsDie(): void
    {
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => 'bad@arcantis.test', 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        $sid = self::sessionCookie($res);
        self::connection()->run("UPDATE accounts SET status = 'banned' WHERE email = 'bad@arcantis.test'");
        self::assertSame(401, $this->request('GET', '/api/v1/auth/me', null, ['arc_sid' => $sid])->status);
        $login = $this->request('POST', '/api/v1/auth/login', ['email' => 'bad@arcantis.test', 'password' => 'sternenstaub42']);
        self::assertSame(403, $login->status);
    }

    public function testRegistrationCanBeClosed(): void
    {
        $this->app->settings->set('registration.open', false);
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => 'late@arcantis.test', 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        self::assertSame(403, $res->status);
        self::assertSame('registration_closed', self::body($res)['error']['code']);
    }

    public function testMaintenanceBlocksPlayersButStatusStaysPublic(): void
    {
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => 'p@arcantis.test', 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        $sid = self::sessionCookie($res);
        $this->app->settings->set('maintenance.enabled', true);
        self::assertSame(503, $this->request('GET', '/api/v1/characters', null, ['arc_sid' => $sid])->status);
        $status = $this->request('GET', '/api/v1/status');
        self::assertSame(200, $status->status);
        self::assertTrue(self::body($status)['data']['maintenance']);

        // Während der Wartung entsteht auch kein neuer Account
        $reg = $this->request('POST', '/api/v1/auth/register', ['email' => 'neu-wartung@arcantis.test', 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        self::assertSame(503, $reg->status);
        self::assertNull(self::connection()->scalar("SELECT id FROM accounts WHERE email = 'neu-wartung@arcantis.test'"));
    }

    public function testOriginIsRejectedWhenNoOriginsAreConfigured(): void
    {
        $app = new \Arcantis\Kernel\App(new \Arcantis\Infra\Config([
            'app' => ['key' => base64_encode(str_repeat('k', 32)), 'allowed_origins' => []],
            'session' => ['secure' => false],
        ]), self::connection());
        $this->app = $app;
        $res = $this->request('POST', '/api/v1/auth/login', ['email' => 'x@arcantis.test', 'password' => 'egal egal egal']);
        self::assertSame(403, $res->status);
        self::assertSame('csrf_origin', self::body($res)['error']['code']);
    }

    public function testStatusReportsRealOnlineCount(): void
    {
        self::assertSame(0, self::body($this->request('GET', '/api/v1/status'))['data']['onlineAccounts']);
        $this->request('POST', '/api/v1/auth/register', ['email' => 'o@arcantis.test', 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        self::assertSame(1, self::body($this->request('GET', '/api/v1/status'))['data']['onlineAccounts']);
    }

    public function testUnknownRouteAndInvalidJson(): void
    {
        self::assertSame(404, $this->request('GET', '/api/v1/nope')->status);
        $req = new \Arcantis\Kernel\Request('POST', '/api/v1/auth/login', ['origin' => 'http://arcantis.test', 'x-csrf-token' => str_repeat('c', 43)], ['arc_csrf' => str_repeat('c', 43)], [], '{kaputt', '1.1.1.1');
        self::assertSame(400, $this->app->handle($req)->status);
    }
}
