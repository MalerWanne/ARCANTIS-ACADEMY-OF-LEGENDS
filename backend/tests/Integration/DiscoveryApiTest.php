<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Domain\World\ContentRepository;
use Arcantis\Kernel\Response;
use Arcantis\Tests\Support\FakeClock;

/**
 * Entdeckungen (content/discoveries.json): POST /world/discover prüft Karte und Abstand serverseitig,
 * setzt das Flag discovered:<key> (idempotent) und vergibt keine Belohnung. Der versteckte Raum hinter der
 * Regalnische der Bibliothek öffnet sich erst nach der Entdeckung „library_hollow_shelf“.
 */
final class DiscoveryApiTest extends DbTestCase
{
    private const APPEARANCE = ['body' => 'average', 'skin' => 's3', 'face' => 'soft', 'eyes' => 'bright', 'eyeColor' => 'green',
        'hair' => 'tousled', 'hairColor' => 'copper', 'outfit' => 'novice', 'robeColor' => 'arcane'];

    private FakeClock $clock;
    private string $sid = '';
    private int $charId = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FakeClock();
        $this->app = $this->makeApp($this->clock);
    }

    private function player(string $email = 'finder@arcantis.test', string $name = 'Ilka Morgentau'): void
    {
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => $email, 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        $this->sid = self::sessionCookie($res);
        $res = $this->request('POST', '/api/v1/characters', ['name' => $name, 'school' => 'astral', 'appearance' => self::APPEARANCE], ['arc_sid' => $this->sid]);
        $this->charId = (int) self::body($res)['data']['character']['id'];
        self::assertSame(200, $this->request('POST', '/api/v1/characters/' . $this->charId . '/select', [], ['arc_sid' => $this->sid])->status);
        $this->data($this->call('POST', 'arrival-complete', []));
    }

    /** @param array<string, mixed>|null $body */
    private function call(string $method, string $path, ?array $body = null): Response
    {
        return $this->request($method, '/api/v1/world/' . $path, $body, ['arc_sid' => $this->sid]);
    }

    /** @return array<string, mixed> */
    private function data(Response $res, int $status = 200): array
    {
        self::assertSame($status, $res->status, $res->body);
        return (array) (self::body($res)['data'] ?? self::body($res)['error']);
    }

    /** Setzt die Position direkt (Testaufbau), als wäre die Figur dorthin gelaufen. */
    private function placeAt(string $map, float $x, float $y): void
    {
        $this->data($this->call('GET', 'state'));
        self::connection()->run('UPDATE character_positions SET map_key = ?, x = ?, y = ? WHERE character_id = ?', [$map, $x, $y, $this->charId]);
        self::connection()->run('UPDATE characters SET map_key = ? WHERE id = ?', [$map, $this->charId]);
    }

    private function discoveredFlags(): int
    {
        return (int) self::connection()->scalar("SELECT COUNT(*) FROM character_flags WHERE character_id = ? AND flag_key LIKE 'discovered:%'", [$this->charId]);
    }

    public function testUnknownKeyIs404(): void
    {
        $this->player();
        $this->placeAt('arcantis.plaza', 14.5, 5.5);
        self::assertSame('not_found', $this->data($this->call('POST', 'discover', ['key' => 'gibt_es_nicht']), 404)['code']);
        self::assertSame('not_found', $this->data($this->call('POST', 'discover', []), 404)['code']);
        // Schlüssel ist nie ein Dateipfad und nie ein beliebiges Flag.
        self::assertSame(404, $this->call('POST', 'discover', ['key' => '../npcs'])->status);
        self::assertSame(404, $this->call('POST', 'discover', ['key' => ['plaza_fountain']])->status);
        self::assertSame(0, $this->discoveredFlags());
    }

    public function testOtherMapIs409WrongMap(): void
    {
        $this->player();
        $this->placeAt('arcantis.portal_hall', 10.5, 4.5);
        $err = $this->data($this->call('POST', 'discover', ['key' => 'plaza_fountain']), 409);
        self::assertSame('wrong_map', $err['code']);
        self::assertSame(0, $this->discoveredFlags());
    }

    public function testTooFarIs409(): void
    {
        $this->player();
        // Brunneninschrift (14.5|6.5), Reichweite 1,6.
        $this->placeAt('arcantis.plaza', 14.5, 3.5);
        $err = $this->data($this->call('POST', 'discover', ['key' => 'plaza_fountain']), 409);
        self::assertSame('too_far', $err['code']);
        self::assertSame([14.5, 3.5], [$err['details']['position']['x'] ?? null, $err['details']['position']['y'] ?? null]);
        self::assertSame(0, $this->discoveredFlags());
    }

    public function testFirstFindThenRepeatWithoutReward(): void
    {
        $this->player();
        $total = count((new ContentRepository())->discoveries());
        $before = $this->data($this->call('GET', 'state'));
        self::assertSame(['found' => 0, 'total' => $total], $before['discoveries']);

        $this->placeAt('arcantis.plaza', 14.5, 5.5);
        $first = $this->data($this->call('POST', 'discover', ['key' => 'plaza_fountain']));
        self::assertTrue($first['firstTime']);
        self::assertSame(1, $first['count']);
        self::assertSame(['key', 'title', 'text', 'kind'], array_keys((array) $first['discovery']));
        self::assertSame('plaza_fountain', $first['discovery']['key']);
        self::assertSame('inscription', $first['discovery']['kind']);
        self::assertSame('Inschrift am Brunnenrand', $first['discovery']['title']);
        self::assertStringContainsString('acht Quellen', $first['discovery']['text']);

        // Wiederholtes Lesen ist erlaubt, liefert den Text erneut, zählt aber nicht doppelt.
        $second = $this->data($this->call('POST', 'discover', ['key' => 'plaza_fountain']));
        self::assertFalse($second['firstTime']);
        self::assertSame(1, $second['count']);
        self::assertSame($first['discovery'], $second['discovery']);
        self::assertSame(1, $this->discoveredFlags());

        $after = $this->data($this->call('GET', 'state'));
        self::assertContains('discovered:plaza_fountain', $after['flags']);
        self::assertSame(['found' => 1, 'total' => $total], $after['discoveries']);
        // Keine Belohnung: Gold, XP und Level unverändert.
        self::assertSame($before['gold'], $after['gold']);
        self::assertSame($before['stats'], $after['stats']);
        self::assertSame($before['character']['level'], $after['character']['level']);

        // Zweite Entdeckung auf derselben Karte zählt weiter.
        $this->placeAt('arcantis.plaza', 24.5, 17.5);
        $view = $this->data($this->call('POST', 'discover', ['key' => 'plaza_south_terrace']));
        self::assertTrue($view['firstTime']);
        self::assertSame(2, $view['count']);
        self::assertSame('viewpoint', $view['discovery']['kind']);
    }

    public function testMovementIsAppliedBeforeTheDistanceCheck(): void
    {
        $this->player();
        $this->placeAt('arcantis.plaza', 14.5, 3.5);
        $this->clock->advance(2.5);
        // Wie beim Ansprechen: Wegpunkte werden zuerst angewendet (Bewegungsuhr), dann zählt die neue Position.
        $res = $this->data($this->call('POST', 'discover', ['key' => 'plaza_fountain', 'map' => 'arcantis.plaza', 'path' => [[14.5, 4.5], [14.5, 5.5]], 'dir' => 's']));
        self::assertTrue($res['firstTime']);
        // Manipulierte Wegpunkte (19 Kacheln auf einmal) werden korrigiert, die Entdeckung scheitert am Abstand.
        $this->placeAt('arcantis.plaza', 5.5, 17.5);
        $this->clock->advance(2.5);
        $err = $this->data($this->call('POST', 'discover', ['key' => 'plaza_south_terrace', 'map' => 'arcantis.plaza', 'path' => [[24.5, 17.5]], 'dir' => 'e']), 409);
        self::assertSame('too_far', $err['code']);
        self::assertSame(1, (int) self::connection()->scalar("SELECT COUNT(*) FROM anti_cheat_events WHERE character_id = ? AND kind = 'move_speed'", [$this->charId]));
    }

    public function testEveryDiscoveryCanBeFoundFromAStandingSpot(): void
    {
        $this->player();
        $content = new ContentRepository();
        $n = 0;
        foreach ($content->discoveries() as $key => $d) {
            $map = $content->map($d['map']);
            self::assertNotNull($map, $key);
            // Nächste begehbare Kachelmitte innerhalb der Reichweite.
            $spot = null;
            for ($y = 0; $y < $map->height && $spot === null; $y++) {
                for ($x = 0; $x < $map->width; $x++) {
                    if ($map->isWalkable($x + 0.5, $y + 0.5) && hypot($x + 0.5 - $d['x'], $y + 0.5 - $d['y']) <= $d['range'] - 0.15) {
                        $spot = [$x + 0.5, $y + 0.5];
                        break;
                    }
                }
            }
            self::assertNotNull($spot, $key);
            $this->placeAt($d['map'], $spot[0], $spot[1]);
            $res = $this->data($this->call('POST', 'discover', ['key' => $key]));
            self::assertSame(++$n, $res['count'], $key);
        }
        self::assertSame(['found' => $n, 'total' => $n], $this->data($this->call('GET', 'state'))['discoveries']);
    }

    public function testHiddenRoomOpensOnlyAfterTheDiscovery(): void
    {
        $this->player();
        // Nische zwischen den Regalen (20|1): der Durchgang hat eine echte Zielkarte, bleibt aber zu.
        $this->placeAt('arcantis.library', 20.5, 1.5);
        $locked = $this->data($this->call('POST', 'portal', ['portal' => 'to_quiet_archive']), 403);
        self::assertSame('portal_locked', $locked['code']);
        self::assertStringContainsString('hohl', $locked['message']);
        $state = $this->data($this->call('GET', 'state'));
        self::assertSame('arcantis.library', $state['map']['key']);
        self::assertNotContains('visited:arcantis.quiet_archive', $state['flags']);
        // Sync „auf“ der versteckten Karte wird abgelehnt.
        self::assertSame('wrong_map', $this->data($this->call('POST', 'sync', ['map' => 'arcantis.quiet_archive', 'path' => [[5.0, 6.5]], 'dir' => 'n']), 409)['code']);
        // Eine andere Entdeckung öffnet den Raum nicht.
        $this->placeAt('arcantis.library', 2.5, 9.5);
        $this->data($this->call('POST', 'discover', ['key' => 'library_lending_book']));
        $this->placeAt('arcantis.library', 20.5, 1.5);
        self::assertSame(403, $this->call('POST', 'portal', ['portal' => 'to_quiet_archive'])->status);

        // Das Buch, das nicht nachgibt (16.5|1.5) – gefunden von davor.
        $this->placeAt('arcantis.library', 16.5, 2.5);
        $found = $this->data($this->call('POST', 'discover', ['key' => 'library_hollow_shelf']));
        self::assertSame('secret', $found['discovery']['kind']);
        self::assertTrue($found['firstTime']);

        $this->placeAt('arcantis.library', 20.5, 1.5);
        $inside = $this->data($this->call('POST', 'portal', ['portal' => 'to_quiet_archive']));
        self::assertSame('arcantis.quiet_archive', $inside['map']['key']);
        self::assertSame('Stilles Archiv', $inside['map']['name']);
        self::assertContains('visited:arcantis.quiet_archive', $inside['flags']);

        // Im Archiv: Tagebuch lesen, dann zurück in die Bibliothek vor die Nische.
        $this->placeAt('arcantis.quiet_archive', 6.5, 4.5);
        self::assertSame('book', $this->data($this->call('POST', 'discover', ['key' => 'archive_founders_journal']))['discovery']['kind']);
        $this->placeAt('arcantis.quiet_archive', 4.5, 8.5);
        $back = $this->data($this->call('POST', 'portal', ['portal' => 'to_library']));
        self::assertSame(['map' => 'arcantis.library', 'x' => 20.5, 'y' => 2.5, 'dir' => 's'], $back['position']);
    }

    public function testDiscoveriesAreIsolatedPerCharacterAndNeedLogin(): void
    {
        self::assertSame(401, $this->request('POST', '/api/v1/world/discover', ['key' => 'plaza_fountain'])->status);
        $this->player();
        $this->placeAt('arcantis.plaza', 14.5, 5.5);
        $this->data($this->call('POST', 'discover', ['key' => 'plaza_fountain']));
        $this->player('zweite@arcantis.test', 'Tamo Weide');
        self::assertSame(0, $this->data($this->call('GET', 'state'))['discoveries']['found']);
        $this->placeAt('arcantis.plaza', 14.5, 5.5);
        self::assertTrue($this->data($this->call('POST', 'discover', ['key' => 'plaza_fountain']))['firstTime']);
    }

    public function testDiscoverNeedsCsrf(): void
    {
        $this->player();
        $res = $this->request('POST', '/api/v1/world/discover', ['key' => 'plaza_fountain'], ['arc_sid' => $this->sid], withCsrf: false);
        self::assertSame(403, $res->status);
    }
}
