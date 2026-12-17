<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Cli\Console;
use Arcantis\Kernel\Response;
use Arcantis\Tests\Support\FakeClock;

/** POST /api/v1/client-errors: Ladefehler des Clients, datensparsam protokolliert (30 Tage). */
final class ClientErrorApiTest extends DbTestCase
{
    private const EMAIL = 'fehler@arcantis.test';

    private FakeClock $clock;
    private string $sid = '';
    private int $accountId = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FakeClock();
        // Festes Stundenfenster der Ratenbegrenzung: der Test läuft nie über eine Fenstergrenze.
        $this->clock->alignToWindow(3600);
        $this->app = $this->makeApp($this->clock);
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => self::EMAIL, 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        $this->sid = self::sessionCookie($res);
        $this->accountId = (int) self::connection()->scalar('SELECT id FROM accounts WHERE email = ?', [self::EMAIL]);
    }

    /** @return array<string, string> */
    private static function report(array $override = []): array
    {
        return array_merge([
            'kind' => 'timeout',
            'asset' => 'phaser',
            'viewport' => '667x375',
            'profile' => 'high',
            'build' => '0.3.0-m2q',
            'message' => 'Zeitlimit 15000 ms überschritten',
        ], $override);
    }

    /** @param array<string, mixed> $body */
    private function send(array $body, bool $withSession = true, bool $withCsrf = true): Response
    {
        return $this->request('POST', '/api/v1/client-errors', $body, $withSession ? ['arc_sid' => $this->sid] : [], $withCsrf);
    }

    /** @return list<array<string, mixed>> */
    private function rows(): array
    {
        return self::connection()->all('SELECT * FROM client_error_logs ORDER BY id');
    }

    public function testStoresReportWithSessionAccountAnd204(): void
    {
        $res = $this->send(self::report());
        self::assertSame(204, $res->status, $res->body);
        self::assertSame('', $res->body);
        $rows = $this->rows();
        self::assertCount(1, $rows);
        $row = $rows[0];
        self::assertSame($this->accountId, (int) $row['account_id']);
        self::assertSame(['timeout', 'phaser', '667x375', 'high', '0.3.0-m2q', 'Zeitlimit 15000 ms überschritten'],
            [$row['kind'], $row['asset'], $row['viewport'], $row['profile'], $row['build'], $row['message']]);
        self::assertNotEmpty($row['created_at']);
    }

    public function testRequiresSession(): void
    {
        $res = $this->send(self::report(), withSession: false);
        self::assertSame(401, $res->status);
        self::assertCount(0, $this->rows());
    }

    public function testRequiresCsrf(): void
    {
        $res = $this->send(self::report(), withCsrf: false);
        self::assertSame(403, $res->status);
        self::assertCount(0, $this->rows());
    }

    public function testRateLimitedAfterThirtyPerHourAndAccount(): void
    {
        for ($i = 1; $i <= 30; $i++) {
            self::assertSame(204, $this->send(self::report(['asset' => 'world/a' . $i . '.webp']))->status, 'Meldung ' . $i);
        }
        $res = $this->send(self::report());
        self::assertSame(429, $res->status);
        self::assertSame('rate_limited', self::body($res)['error']['code'] ?? null);
        self::assertCount(30, $this->rows());

        // Neues Stundenfenster: wieder erlaubt.
        $this->clock->advance(3600);
        self::assertSame(204, $this->send(self::report())->status);
    }

    /** Fix-Welle I3: Szenen-Wächter meldet „scene“ (Szenenaufbau warf / kein WebGL). */
    public function testAcceptsSceneKind(): void
    {
        self::assertSame(204, $this->send(self::report(['kind' => 'scene', 'asset' => 'scene', 'message' => 'Error: Testfehler']))->status);
        self::assertSame('scene', $this->rows()[0]['kind']);
    }

    public function testTruncatesOverlongFieldsAndSanitizesInvalidOnes(): void
    {
        $res = $this->send([
            'kind' => 'decode',
            'asset' => str_repeat('ä', 300),
            'viewport' => '<script>alert(1)</script>',
            'profile' => str_repeat('p', 40),
            'build' => str_repeat('1', 80),
            'message' => "Zeile 1\nZeile 2\x00\x07" . str_repeat('x', 600),
        ]);
        self::assertSame(204, $res->status, $res->body);
        $row = $this->rows()[0];
        self::assertSame(str_repeat('ä', 128), $row['asset']);
        self::assertSame('', $row['viewport'], 'ungültiges Format wird verworfen');
        self::assertSame('', $row['profile']);
        self::assertSame(str_repeat('1', 32), $row['build']);
        self::assertSame(255, mb_strlen((string) $row['message']));
        self::assertStringStartsWith('Zeile 1 Zeile 2 x', (string) $row['message'], 'Steuerzeichen entfernt');
    }

    public function testRejectsUnknownKindAndMissingAsset(): void
    {
        // Projektkonvention: Validierungsfehler sind 400 'validation'.
        foreach ([self::report(['kind' => 'exploit']), self::report(['asset' => '   ']), ['kind' => 'http', 'asset' => ['nested' => 1]]] as $body) {
            $res = $this->send($body);
            self::assertSame(400, $res->status, $res->body);
            self::assertSame('validation', self::body($res)['error']['code'] ?? null);
        }
        self::assertCount(0, $this->rows());
    }

    public function testStoresNoIpOrEmail(): void
    {
        // Selbst wenn der Client sie mitschickt: es gibt keine Spalten dafür, und Freitext wird nicht übernommen.
        self::assertSame(204, $this->send(self::report(['ip' => '10.1.2.3', 'email' => self::EMAIL]))->status);
        $row = $this->rows()[0];
        self::assertSame(['id', 'account_id', 'kind', 'asset', 'viewport', 'profile', 'build', 'message', 'created_at'], array_keys($row));
        $all = implode('|', array_map('strval', $row));
        self::assertStringNotContainsString('10.1.2.3', $all);
        self::assertStringNotContainsString(self::EMAIL, $all);
    }

    public function testCronDeletesEntriesOlderThanThirtyDays(): void
    {
        $db = self::connection();
        $insert = 'INSERT INTO client_error_logs (account_id, kind, asset, viewport, profile, build, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3) - INTERVAL ? DAY)';
        $db->run($insert, [$this->accountId, 'http', 'alt', '1x1', 'low', 'b', 'm', 31]);
        $db->run($insert, [$this->accountId, 'http', 'frisch', '1x1', 'low', 'b', 'm', 29]);

        $out = fopen('php://memory', 'w+');
        self::assertNotFalse($out);
        self::assertSame(0, (new Console($db, $out, $this->app->crypto))->run(['cron:run']));
        rewind($out);
        self::assertStringContainsString('client_errors=1', (string) stream_get_contents($out));
        self::assertSame(['frisch'], array_column($this->rows(), 'asset'));
    }
}
