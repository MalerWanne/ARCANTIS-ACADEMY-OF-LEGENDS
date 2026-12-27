<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Kernel\Response;
use Arcantis\Tests\Support\FakeClock;

final class WorldApiTest extends DbTestCase
{
    private const APPEARANCE = ['body' => 'average', 'skin' => 's3', 'face' => 'soft', 'eyes' => 'bright', 'eyeColor' => 'green',
        'hair' => 'tousled', 'hairColor' => 'copper', 'outfit' => 'novice', 'robeColor' => 'arcane'];

    /** Pause zwischen zwei Abschnitten: volles Guthaben (2,5 s × 4,725 = 11,8 Kacheln). */
    private const PAUSE = 2.5;

    private FakeClock $clock;
    private string $sid = '';
    private int $charId = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FakeClock();
        $this->app = $this->makeApp($this->clock);
    }

    /** $arrived = Ankunftssequenz schon gesehen (Flag arrival_seen), sonst holt der Server die Figur zum Ankunftspunkt. */
    private function player(string $email = 'welt@arcantis.test', string $name = 'Mira Sternwind', bool $select = true, bool $arrived = true): void
    {
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => $email, 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        $this->sid = self::sessionCookie($res);
        $res = $this->request('POST', '/api/v1/characters', ['name' => $name, 'school' => 'tempest', 'appearance' => self::APPEARANCE], ['arc_sid' => $this->sid]);
        $this->charId = (int) self::body($res)['data']['character']['id'];
        if ($select) {
            self::assertSame(200, $this->request('POST', '/api/v1/characters/' . $this->charId . '/select', [], ['arc_sid' => $this->sid])->status);
            if ($arrived) {
                $this->data($this->call('POST', 'arrival-complete', []));
            }
        }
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

    /**
     * @param list<array{float, float}> $path
     * @return array<string, mixed>
     */
    private function sync(string $map, array $path, string $dir = 's'): array
    {
        return $this->data($this->call('POST', 'sync', ['map' => $map, 'path' => $path, 'dir' => $dir]));
    }

    /**
     * Läuft Punkt für Punkt mit realistischen Pausen (jeder Abschnitt muss ins Bewegungsguthaben passen).
     * @param list<array{float, float}> $points
     */
    private function walk(string $map, array $points): void
    {
        foreach ($points as $p) {
            $this->clock->advance(self::PAUSE);
            $res = $this->sync($map, [$p]);
            self::assertFalse($res['corrected'], 'Bewegung wurde korrigiert: ' . json_encode($res));
        }
    }

    /**
     * Spricht an und wählt so lange die erste (bzw. angegebene) Antwort, bis das Gespräch endet.
     * @param array<string, int> $picks Knoten → Antwort-ID
     * @return array<string, mixed>
     */
    private function converse(string $npc, array $picks = []): array
    {
        $dialogue = $this->data($this->call('POST', 'talk', ['npc' => $npc]))['dialogue'];
        $last = [];
        for ($i = 0; $dialogue !== null && $i < 12; $i++) {
            $choice = $picks[$dialogue['node']] ?? $dialogue['choices'][0]['id'];
            $last = $this->data($this->call('POST', 'choose', ['npc' => $npc, 'node' => $dialogue['node'], 'choice' => $choice]));
            $dialogue = $last['dialogue'];
        }
        self::assertNull($dialogue, 'Gespräch endet nicht');
        return $last;
    }

    private function setFlag(string $flag): void
    {
        self::connection()->run('INSERT INTO character_flags (character_id, flag_key, set_at) VALUES (?, ?, UTC_TIMESTAMP(3))', [$this->charId, $flag]);
    }

    private function anticheatCount(string $kind): int
    {
        return (int) self::connection()->scalar('SELECT COUNT(*) FROM anti_cheat_events WHERE character_id = ? AND kind = ?', [$this->charId, $kind]);
    }

    public function testRequiresSelectedLivingCharacter(): void
    {
        $this->player(select: false);
        self::assertSame('no_character', $this->data($this->call('GET', 'state'), 409)['code']);

        $this->request('POST', '/api/v1/characters/' . $this->charId . '/select', [], ['arc_sid' => $this->sid]);
        self::assertSame(200, $this->call('GET', 'state')->status);

        $this->request('POST', '/api/v1/characters/' . $this->charId . '/delete', ['confirmName' => 'Mira Sternwind'], ['arc_sid' => $this->sid]);
        self::assertSame(409, $this->call('POST', 'sync', ['map' => 'arcantis.portal_hall', 'path' => [], 'dir' => 's'])->status);
        self::assertSame(401, $this->request('GET', '/api/v1/world/state')->status);
    }

    public function testNewCharacterArrivesOnThePlaza(): void
    {
        $this->player(arrived: false);
        self::assertSame('arcantis.plaza', self::connection()->scalar('SELECT map_key FROM characters WHERE id = ?', [$this->charId]));
        $state = $this->data($this->call('GET', 'state'));
        self::assertSame('arcantis.plaza', $state['map']['key']);
        self::assertSame(['map' => 'arcantis.plaza', 'x' => 7.5, 'y' => 8.5, 'dir' => 'w'], $state['position']);
        self::assertSame([], $state['flags']);
        self::assertSame(['current' => 'greet_vaelorian', 'done' => []], $state['tutorial']);
        self::assertSame('Mira Sternwind', $state['character']['name']);
    }

    /** Bewegungstests laufen in der Portalhalle (feste Säulen, bekannte Maße). */
    private function inPortalHall(): void
    {
        $this->placeAt('arcantis.portal_hall', 10.5, 4.5);
    }

    public function testValidMoveIsAccepted(): void
    {
        $this->player();
        $this->inPortalHall();
        $res = $this->sync('arcantis.portal_hall', [[11.0, 4.8], [11.5, 5.0]], 'se');
        self::assertFalse($res['corrected']);
        self::assertEquals(['map' => 'arcantis.portal_hall', 'x' => 11.5, 'y' => 5.0, 'dir' => 'se'], $res['position']);
        self::assertSame(0, $this->anticheatCount('move_speed') + $this->anticheatCount('move_blocked'));
    }

    public function testSpeedHackIsCorrectedAndReported(): void
    {
        $this->player();
        $this->inPortalHall();
        self::assertFalse($this->sync('arcantis.portal_hall', [[10.5, 13.5]])['corrected']);
        $this->clock->advance(0.2);
        $res = $this->sync('arcantis.portal_hall', [[10.5, 9.0], [10.5, 4.5]]);
        self::assertTrue($res['corrected']);
        self::assertSame(13.5, $res['position']['y'], 'Kein Teilschritt darf über das Guthaben hinausgehen');
        self::assertSame(1, $this->anticheatCount('move_speed'));
    }

    public function testMovementBudgetCannotBeBanked(): void
    {
        $this->player();
        $this->inPortalHall();
        $this->sync('arcantis.portal_hall', [[10.5, 3.5], [1.5, 3.5]]);
        $this->clock->advance(120);
        $res = $this->sync('arcantis.portal_hall', [[16.5, 3.5]]);
        self::assertTrue($res['corrected'], '15 Kacheln nach langer Pause sind trotzdem zu viel');
        self::assertSame(1.5, $res['position']['x']);
    }

    public function testWallsCannotBeCrossed(): void
    {
        $this->player();
        $this->inPortalHall();
        $res = $this->sync('arcantis.portal_hall', [[10.5, 1.5]]);
        self::assertTrue($res['corrected']);
        self::assertSame(['map' => 'arcantis.portal_hall', 'x' => 10.5, 'y' => 4.5], array_slice($res['position'], 0, 3));

        // Ziel begehbar, aber die Strecke führt durch eine Säule.
        $res = $this->sync('arcantis.portal_hall', [[2.5, 4.5]]);
        self::assertTrue($res['corrected']);
        self::assertSame(10.5, $res['position']['x']);
        self::assertSame(2, $this->anticheatCount('move_blocked'));

        // Außerhalb der Karte.
        self::assertTrue($this->sync('arcantis.portal_hall', [[-3.0, 4.5]])['corrected']);
    }

    public function testRejectsWrongMapAndMalformedPaths(): void
    {
        $this->player();
        $this->inPortalHall();
        self::assertSame('wrong_map', $this->data($this->call('POST', 'sync', ['map' => 'arcantis.plaza', 'path' => [[7.5, 2.5]], 'dir' => 's']), 409)['code']);
        $tooLong = array_fill(0, 41, [10.5, 4.5]);
        self::assertSame(400, $this->call('POST', 'sync', ['map' => 'arcantis.portal_hall', 'path' => $tooLong, 'dir' => 's'])->status);
        self::assertSame(400, $this->call('POST', 'sync', ['map' => 'arcantis.portal_hall', 'path' => [['a', 'b']], 'dir' => 's'])->status);
        self::assertSame(400, $this->call('POST', 'sync', ['map' => 'arcantis.portal_hall', 'path' => 'x', 'dir' => 's'])->status);
    }

    public function testPortalRequiresProximity(): void
    {
        $this->player();
        self::assertSame('portal_far', $this->data($this->call('POST', 'portal', ['portal' => 'to_entrance']), 409)['code']);
        self::assertSame(404, $this->call('POST', 'portal', ['portal' => 'to_nowhere'])->status);

        // Vom Ankunftspunkt an Vaelorian vorbei zur Tür der Eingangshalle.
        $this->clock->advance(self::PAUSE);
        $state = $this->data($this->call('POST', 'portal', ['portal' => 'to_entrance', 'map' => 'arcantis.plaza', 'path' => [[5.5, 10.5], [2.5, 9.5]], 'dir' => 'w']));
        self::assertSame('arcantis.entrance_hall', $state['map']['key']);
        self::assertSame(['map' => 'arcantis.entrance_hall', 'x' => 18.5, 'y' => 7.5, 'dir' => 'nw'], $state['position']);
        self::assertContains('visited:arcantis.entrance_hall', $state['flags']);
        self::assertSame('arcantis.entrance_hall', self::connection()->scalar('SELECT map_key FROM characters WHERE id = ?', [$this->charId]));
        self::assertSame('arcantis.entrance_hall', $this->data($this->call('GET', 'state'))['map']['key']);
    }

    public function testArrivalDoesNotResendOldCharactersOnTheLetterErrand(): void
    {
        // Bestandsfigur, die den Brief schon abgegeben hat, aber die Ankunft noch nicht kennt.
        $this->player(arrived: false);
        foreach (['met_liora', 'letter_delivered', 'riddle_solved'] as $flag) {
            $this->setFlag($flag);
        }
        $dialogue = $this->data($this->call('POST', 'talk', ['npc' => 'vaelorian']))['dialogue'];
        self::assertSame('arrival_return', $dialogue['node']);
        self::assertStringNotContainsString('Brief zu Wenna', $dialogue['text']);
        $last = $this->converse('vaelorian');
        self::assertContains('met_vaelorian', $last['flags']);
        self::assertNotContains('has_letter', $last['flags'], 'kein neuer Botengang');
        self::assertSame('meet_teacher', $last['tutorial']['current']);
    }

    public function testPortalHallExitIsNoLongerLocked(): void
    {
        // Liora steht jetzt in der Eingangshalle: wer ohne sie in der Portalhalle steht, darf nicht festsitzen.
        $this->player();
        $this->placeAt('arcantis.portal_hall', 10.5, 14.5);
        $state = $this->data($this->call('POST', 'portal', ['portal' => 'to_entrance']));
        self::assertSame('arcantis.entrance_hall', $state['map']['key']);
        self::assertNotContains('met_liora', $state['flags']);
    }

    /** Setzt die Position direkt (Testaufbau), als wäre die Figur dorthin gelaufen. */
    private function placeAt(string $map, float $x, float $y): void
    {
        $this->data($this->call('GET', 'state'));
        self::connection()->run('UPDATE character_positions SET map_key = ?, x = ?, y = ? WHERE character_id = ?', [$map, $x, $y, $this->charId]);
        self::connection()->run('UPDATE characters SET map_key = ? WHERE id = ?', [$map, $this->charId]);
    }

    public function testLockedAreasCannotBeEnteredByManipulation(): void
    {
        $this->player();
        $this->placeAt('arcantis.plaza', 24.5, 2.5);
        $text = 'Dieser Bereich öffnet sich mit Kapitel 1 (Meilenstein M5).';

        // (a) Barriere-Portal direkt daneben: gesperrt, Text aus den Karteninhalten.
        $locked = $this->data($this->call('POST', 'portal', ['portal' => 'to_garden']), 403);
        self::assertSame('portal_locked', $locked['code']);
        self::assertSame($text, $locked['message']);
        // Auch mit gesetztem Flag bleibt der Bereich zu: dahinter gibt es (noch) keine Karte.
        $this->setFlag('chapter1.garden');
        self::assertSame('portal_locked', $this->data($this->call('POST', 'portal', ['portal' => 'to_garden']), 403)['code']);
        // (b) Portalnamen anderer Karten gibt es hier nicht.
        foreach (['to_catacombs', 'to_residential', 'to_world_west', 'to_school_hall'] as $foreign) {
            self::assertSame(404, $this->call('POST', 'portal', ['portal' => $foreign])->status, $foreign);
        }

        // (c) Bewegung „auf“ der Zielkarte des versperrten Bereichs.
        foreach (['arcantis.garden', 'arcantis.residential', 'arcantis.catacombs', 'arcantis.market'] as $map) {
            self::assertSame('wrong_map', $this->data($this->call('POST', 'sync', ['map' => $map, 'path' => [[1.5, 1.5]], 'dir' => 's']), 409)['code'], $map);
        }

        // (d) Position und Karte unverändert, kein Besuch des Bereichs vermerkt.
        $state = $this->data($this->call('GET', 'state'));
        self::assertSame(['map' => 'arcantis.plaza', 'x' => 24.5, 'y' => 2.5], array_slice($state['position'], 0, 3));
        self::assertSame('arcantis.plaza', self::connection()->scalar('SELECT map_key FROM characters WHERE id = ?', [$this->charId]));
        self::assertNotContains('visited:arcantis.garden', $state['flags']);

        // (e) Mitgeschickte Bewegung in die Barriere hinein wird korrigiert (Barriere blockiert), das Portal bleibt zu.
        $this->clock->advance(self::PAUSE);
        $res = $this->call('POST', 'portal', ['portal' => 'to_garden', 'map' => 'arcantis.plaza', 'path' => [[24.5, 1.5], [24.5, 0.5]], 'dir' => 'n']);
        self::assertSame(403, $res->status);
        self::assertSame(1, $this->anticheatCount('move_blocked'));
        $state = $this->data($this->call('GET', 'state'));
        self::assertSame(['map' => 'arcantis.plaza', 'x' => 24.5, 'y' => 1.5], array_slice($state['position'], 0, 3));
    }

    public function testSavedPositionOnBlockedTileIsMovedToNearestSpawn(): void
    {
        $this->player();
        // (1|9) war vor dem Umbau begehbar (Westweg des Platzes), jetzt liegt dort die Fassade der Eingangshalle.
        $this->placeAt('arcantis.plaza', 1.5, 9.5);
        $state = $this->data($this->call('GET', 'state'));
        self::assertSame(['map' => 'arcantis.plaza', 'x' => 4.5, 'y' => 9.5, 'dir' => 'se'], $state['position'], 'nächster Startpunkt: from_entrance');
        self::assertEquals([4.5, 9.5], array_map('floatval', array_values((array) self::connection()->one(
            'SELECT x, y FROM character_positions WHERE character_id = ?', [$this->charId]))));

        // Danach ist normale Bewegung ohne Korrektur und ohne Anti-Cheat-Meldung möglich.
        $this->walk('arcantis.plaza', [[6.5, 10.5]]);
        self::assertSame(0, $this->anticheatCount('move_blocked') + $this->anticheatCount('move_speed'));

        // Alte Lücke in der Nordmauer (7|0) → nächster Startpunkt vor dem Arenabogen.
        $this->placeAt('arcantis.plaza', 7.5, 0.5);
        self::assertSame(['map' => 'arcantis.plaza', 'x' => 5.5, 'y' => 2.5, 'dir' => 's'], $this->data($this->call('GET', 'state'))['position']);
    }

    public function testAllPortalsLeadToMapsOrAreLockedForGood(): void
    {
        $content = new \Arcantis\Domain\World\ContentRepository();
        $keys = $content->mapKeys();
        self::assertCount(8, $keys, 'sieben Karten und das Stille Archiv (versteckter Raum)');
        foreach ($keys as $key) {
            foreach ((array) $content->map($key)?->portals as $name => $portal) {
                $target = $content->map($portal['target']);
                if ($target === null) {
                    self::assertNotNull($portal['requiresFlag'], "$key/$name");
                    self::assertNotNull($portal['lockedText'], "$key/$name");
                } else {
                    self::assertArrayHasKey($portal['targetSpawn'], $target->spawns, "$key/$name");
                }
            }
        }
    }

    public function testTalkRequiresNpcNearbyOnSameMap(): void
    {
        $this->player();
        $this->placeAt('arcantis.entrance_hall', 10.5, 12.5);
        self::assertSame('npc_far', $this->data($this->call('POST', 'talk', ['npc' => 'liora']), 409)['code']);
        self::assertSame(404, $this->call('POST', 'talk', ['npc' => 'vaelorian'])->status);
        self::assertSame(404, $this->call('POST', 'talk', ['npc' => '../../config/config'])->status);

        // Bewegung im selben Request mitschicken.
        $this->clock->advance(self::PAUSE);
        $res = $this->data($this->call('POST', 'talk', ['npc' => 'liora', 'map' => 'arcantis.entrance_hall', 'path' => [[10.5, 7.5], [16.5, 7.5]], 'dir' => 'e']));
        self::assertSame('intro', $res['dialogue']['node']);
        self::assertSame('Liora Feywick', $res['dialogue']['speaker']);
        self::assertStringNotContainsString('{name}', $res['dialogue']['text']);
    }

    /**
     * Wandernde NPCs (Review-Fokus 3): Der Client zeigt Cassian irgendwo in seinem Wanderbereich (19|4, 5×5).
     * Steht die Figur 1,5 Kacheln neben dem Rand und 4 Kacheln vom Heimatpunkt (21,5|6,5), muss das Gespräch gelingen.
     */
    public function testTalkUsesWanderArea(): void
    {
        $this->player();
        $this->placeAt('arcantis.plaza', 25.5, 6.5);
        $res = $this->data($this->call('POST', 'talk', ['npc' => 'cassian']));
        self::assertSame('cassian', $res['dialogue']['npc']);
        // Auch das Weiterführen (DIALOGUE_RANGE) rechnet mit dem Bereich.
        $this->data($this->call('POST', 'choose', ['npc' => 'cassian', 'node' => $res['dialogue']['node'], 'choice' => $res['dialogue']['choices'][0]['id']]));

        // Weiter weg als TALK_RANGE vom nächsten Randpunkt: abgelehnt.
        $this->placeAt('arcantis.plaza', 26.5, 12.5);
        self::assertSame('npc_far', $this->data($this->call('POST', 'talk', ['npc' => 'cassian']), 409)['code']);
        // Ohne Wanderbereich zählt weiter der Heimatpunkt: Vaelorian (5,5|8,5) ist von 8,5|8,5 aus zu weit.
        $this->placeAt('arcantis.plaza', 8.5, 8.5);
        self::assertSame('npc_far', $this->data($this->call('POST', 'talk', ['npc' => 'vaelorian']), 409)['code']);
        $this->placeAt('arcantis.plaza', 7.5, 8.5);
        self::assertSame(200, $this->call('POST', 'talk', ['npc' => 'vaelorian'])->status);
    }

    public function testDialogueNodesCannotBeSkipped(): void
    {
        $this->player();
        $this->placeAt('arcantis.entrance_hall', 16.5, 7.5);
        $this->data($this->call('POST', 'talk', ['npc' => 'liora']));
        // Direkt zum Knoten mit dem Flag-Effekt springen.
        self::assertSame('dialogue_state', $this->data($this->call('POST', 'choose', ['npc' => 'liora', 'node' => 'next', 'choice' => 0]), 409)['code']);
        self::assertSame(400, $this->call('POST', 'choose', ['npc' => 'liora', 'node' => 'intro', 'choice' => 7])->status);
        self::assertSame(400, $this->call('POST', 'choose', ['npc' => 'liora', 'node' => 'intro', 'choice' => '0'])->status);
        self::assertSame(['arrival_seen'], $this->data($this->call('GET', 'state'))['flags']);

        // Nach dem Gespräch ist der Zustand weg: erneutes Wählen geht nicht.
        $this->converse('liora');
        self::assertSame(409, $this->call('POST', 'choose', ['npc' => 'liora', 'node' => 'next', 'choice' => 0])->status);
    }

    public function testConditionLockedChoiceIsHiddenAndRejected(): void
    {
        $this->player();
        $this->setFlag('met_liora');
        $this->placeAt('arcantis.entrance_hall', 16.5, 7.5);
        $dialogue = $this->data($this->call('POST', 'talk', ['npc' => 'liora']))['dialogue'];
        self::assertSame('idle', $dialogue['node']);
        self::assertSame([1], array_column($dialogue['choices'], 'id'));
        self::assertSame('invalid_choice', $this->data($this->call('POST', 'choose', ['npc' => 'liora', 'node' => 'idle', 'choice' => 0]), 400)['code']);

        $this->setFlag('met_cassian');
        $dialogue = $this->data($this->call('POST', 'talk', ['npc' => 'liora']))['dialogue'];
        self::assertSame([0, 1], array_column($dialogue['choices'], 'id'));
        $next = $this->data($this->call('POST', 'choose', ['npc' => 'liora', 'node' => 'idle', 'choice' => 0]))['dialogue'];
        self::assertSame('about_cassian', $next['node']);
    }

    public function testFullTutorialProgression(): void
    {
        $this->player(arrived: false); // Tempest → Professor Voltrix
        $state = $this->data($this->call('GET', 'state'));
        self::assertSame('greet_vaelorian', $state['tutorial']['current']);

        // Ankunft: Vaelorian steht vor dem Ankunftspunkt, das Gespräch beginnt ohne Laufen.
        $dialogue = $this->data($this->call('POST', 'talk', ['npc' => 'vaelorian']))['dialogue'];
        self::assertSame('arrival_welcome', $dialogue['node']);
        $last = $this->converse('vaelorian');
        self::assertContains('met_vaelorian', $last['flags']);
        self::assertContains('has_letter', $last['flags']);
        self::assertSame('meet_liora', $last['tutorial']['current']);
        $this->data($this->call('POST', 'arrival-complete', []));

        $this->walk('arcantis.plaza', [[5.5, 10.5], [2.5, 9.5]]);
        $this->data($this->call('POST', 'portal', ['portal' => 'to_entrance']));

        // Eingangshalle: Liora steht gleich hinter dem Tor vom Platz.
        $this->walk('arcantis.entrance_hall', [[17.0, 7.5]]);
        $last = $this->converse('liora');
        self::assertContains('met_liora', $last['flags']);
        self::assertSame('meet_teacher', $last['tutorial']['current']);

        // Halle der Schulen: Tor hinten links; die eigene Lehrkraft steht an der Station der Schule.
        $this->walk('arcantis.entrance_hall', [[12.5, 7.5], [6.5, 7.5], [6.5, 1.5]]);
        $state = $this->data($this->call('POST', 'portal', ['portal' => 'to_school_hall']));
        self::assertSame('arcantis.school_hall', $state['map']['key']);
        $this->walk('arcantis.school_hall', [[12.5, 8.5], [12.5, 4.5], [10.5, 3.5]]);
        $last = $this->converse('voltrix');
        self::assertContains('met_teacher', $last['flags']);
        self::assertSame('deliver_letter', $last['tutorial']['current']);

        // Zurück in die Eingangshalle und durch das rechte hintere Tor in die Bibliothek.
        $this->walk('arcantis.school_hall', [[12.5, 8.5], [16.5, 8.5], [16.5, 10.5]]);
        $this->data($this->call('POST', 'portal', ['portal' => 'to_entrance']));
        $this->walk('arcantis.entrance_hall', [[6.5, 7.5], [14.5, 7.5], [14.5, 1.5]]);
        $state = $this->data($this->call('POST', 'portal', ['portal' => 'to_library']));
        self::assertSame('arcantis.library', $state['map']['key']);

        $this->walk('arcantis.library', [[12.5, 12.5]]);
        // Falsche Antwort führt zurück zum Rätsel, die richtige löst es.
        $last = $this->converse('wenna', ['riddle' => 1]);
        self::assertContains('letter_delivered', $last['flags']);
        self::assertContains('riddle_solved', $last['flags']);
        self::assertNull($last['tutorial']['current']);
        self::assertSame(['greet_vaelorian', 'meet_liora', 'meet_teacher', 'deliver_letter', 'riddle'], $last['tutorial']['done']);
    }

    public function testArrivalBringsCharacterToThePlazaUntilSeen(): void
    {
        // Bestandsfigur ohne arrival_seen, gespeichert in der Bibliothek: die Ankunft holt sie einmal auf den Platz.
        $this->player(arrived: false);
        $this->placeAt('arcantis.library', 12.5, 12.5);
        self::connection()->run("INSERT INTO character_dialogue_state (character_id, npc_key, node_key, updated_at) VALUES (?, 'wenna', 'riddle', UTC_TIMESTAMP(3))", [$this->charId]);
        $state = $this->data($this->call('GET', 'state'));
        self::assertSame(['map' => 'arcantis.plaza', 'x' => 7.5, 'y' => 8.5, 'dir' => 'w'], $state['position']);
        self::assertSame('arcantis.plaza', self::connection()->scalar('SELECT map_key FROM characters WHERE id = ?', [$this->charId]));
        self::assertSame(0, (int) self::connection()->scalar('SELECT COUNT(*) FROM character_dialogue_state WHERE character_id = ?', [$this->charId]));

        // Neuladen mitten in der Sequenz (Flag fehlt weiter): wieder am Ankunftspunkt, keine Doppelung.
        $this->walk('arcantis.plaza', [[8.5, 10.5]]);
        self::assertSame(['map' => 'arcantis.plaza', 'x' => 7.5, 'y' => 8.5, 'dir' => 'w'], $this->data($this->call('GET', 'state'))['position']);

        // Mit Flag nie wieder: die Position bleibt, wo sie ist.
        $this->data($this->call('POST', 'arrival-complete', []));
        $this->placeAt('arcantis.library', 12.5, 12.5);
        self::assertSame(['map' => 'arcantis.library', 'x' => 12.5, 'y' => 12.5], array_slice($this->data($this->call('GET', 'state'))['position'], 0, 3));
        self::assertSame(['map' => 'arcantis.library', 'x' => 12.5, 'y' => 12.5], array_slice($this->data($this->call('GET', 'state'))['position'], 0, 3));
    }

    public function testOldTutorialProgressMapsToTheNewSteps(): void
    {
        // Alter Stand „Liora begrüßt, Platz besucht“ (alte Schritte meet_liora/reach_plaza): weiter bei Vaelorian.
        $this->player(arrived: false);
        foreach (['prolog_seen', 'met_liora', 'visited:arcantis.entrance_hall', 'visited:arcantis.plaza', 'reach_plaza'] as $flag) {
            $this->setFlag($flag);
        }
        $state = $this->data($this->call('GET', 'state'));
        self::assertSame(['current' => 'greet_vaelorian', 'done' => ['meet_liora']], $state['tutorial']);
        // Die Ankunft führt zu Vaelorian; danach geht es bei der Lehrkraft weiter (Liora ist erledigt).
        $last = $this->converse('vaelorian');
        self::assertSame(['current' => 'meet_teacher', 'done' => ['greet_vaelorian', 'meet_liora']], $last['tutorial']);

        // Alter Endstand (alle alten Schritte erledigt, aber nie bei der Lehrkraft): nur meet_teacher bleibt offen.
        $this->player('alt@arcantis.test', 'Tamo Weide');
        foreach (['met_liora', 'visited:arcantis.plaza', 'met_vaelorian', 'has_letter', 'letter_delivered', 'riddle_solved'] as $flag) {
            $this->setFlag($flag);
        }
        $state = $this->data($this->call('GET', 'state'));
        self::assertSame(['current' => 'meet_teacher', 'done' => ['greet_vaelorian', 'meet_liora', 'deliver_letter', 'riddle']], $state['tutorial']);
        $this->placeAt('arcantis.school_hall', 10.5, 3.5);
        $last = $this->converse('voltrix');
        self::assertNull($last['tutorial']['current']);
        self::assertCount(5, $last['tutorial']['done']);
    }

    public function testEveryPassageLeadsToItsTarget(): void
    {
        $this->player();
        $content = new \Arcantis\Domain\World\ContentRepository();
        $this->setFlag('met_liora');
        // Versteckte Durchgänge (requiresFlag discovered:…) öffnen sich nach der Entdeckung, siehe DiscoveryApiTest.
        $this->setFlag('discovered:library_hollow_shelf');
        foreach ($content->mapKeys() as $key) {
            foreach ($content->map($key)?->portals ?? [] as $name => $portal) {
                if ($content->map($portal['target']) === null) {
                    continue;
                }
                $this->placeAt($key, $portal['x'] + $portal['w'] / 2, $portal['y'] + $portal['h'] / 2);
                $state = $this->data($this->call('POST', 'portal', ['portal' => $name]));
                self::assertSame($portal['target'], $state['map']['key'], "$key/$name");
            }
        }
    }

    public function testPrologFlagAndIsolationBetweenAccounts(): void
    {
        $this->player(arrived: false);
        $this->data($this->call('POST', 'prolog-complete', []));
        $this->sync('arcantis.plaza', [[8.5, 10.0]]);
        self::assertSame(['prolog_seen'], $this->data($this->call('GET', 'state'))['flags']);

        $this->player('zweite@arcantis.test', 'Tamo Weide', arrived: false);
        $state = $this->data($this->call('GET', 'state'));
        self::assertSame([], $state['flags']);
        self::assertSame(7.5, $state['position']['x']);
    }

    public function testStateIncludesStatsAndZeroGold(): void
    {
        $this->player();
        $state = $this->data($this->call('GET', 'state'));
        self::assertSame(0, $state['gold']);
        $stats = (array) $state['stats'];
        self::assertSame(['hp', 'hpMax', 'mana', 'manaMax', 'xp', 'xpLevelStart', 'xpNext'], array_keys($stats));
        self::assertSame($stats['hpMax'], $stats['hp']);
        self::assertSame(0, $stats['xp']);
        $this->data($this->call('GET', 'state'));
        self::assertSame(1, (int) self::$db?->scalar('SELECT COUNT(*) FROM character_wallets WHERE character_id = ?', [$this->charId]));
    }

    /**
     * Task 25: GET world/state nennt laufende Abklingzeiten der Gegner der aktuellen Karte (Spawnname → Sekunden,
     * aufgerundet) – fremde Karten und abgelaufene Einträge fehlen – und ob eine Siegbelohnung aussteht. Nur lesend.
     */
    public function testStateListsSpawnCooldownsOfTheCurrentMapAndPendingReward(): void
    {
        $this->player();
        $this->placeAt('arcantis.arena', 16.5, 6.5);
        $db = self::connection();
        $at = fn (float $s): string => $this->clock->sql((int) $s);
        $db->run('INSERT INTO character_spawn_cooldowns (character_id, spawn_key, available_at) VALUES (?, ?, ?), (?, ?, ?), (?, ?, ?)', [
            $this->charId, 'arcantis.arena:broom_ne', $at(42),
            $this->charId, 'arcantis.arena:fire_spirit_se', $at(-5),
            $this->charId, 'arcantis.plaza:frostling_east', $at(30),
        ]);
        $state = $this->data($this->call('GET', 'state'));
        self::assertSame(['broom_ne' => 42], $state['spawnCooldowns']);
        self::assertFalse($state['rewardPending']);
        $this->clock->advance(41.5);
        self::assertSame(['broom_ne' => 1], $this->data($this->call('GET', 'state'))['spawnCooldowns']);
        $this->clock->advance(1);
        self::assertSame([], $this->data($this->call('GET', 'state'))['spawnCooldowns']);
        self::assertSame(3, (int) $db->scalar('SELECT COUNT(*) FROM character_spawn_cooldowns WHERE character_id = ?', [$this->charId]), 'GET schreibt nichts');
    }

    public function testArrivalFlagIsIdempotent(): void
    {
        $this->player(arrived: false);
        self::assertNotContains('arrival_seen', (array) $this->data($this->call('GET', 'state'))['flags']);
        $first = $this->data($this->call('POST', 'arrival-complete', []));
        $second = $this->data($this->call('POST', 'arrival-complete', []));
        self::assertSame($first['flags'], $second['flags']);
        self::assertSame(1, count(array_keys((array) $second['flags'], 'arrival_seen', true)));
        self::assertContains('arrival_seen', (array) $this->data($this->call('GET', 'state'))['flags']);
    }

    public function testArrivalRequiresLogin(): void
    {
        self::assertSame(401, $this->request('POST', '/api/v1/world/arrival-complete', [])->status);
    }

    public function testVaelorianNamesTheTeacherOfThePlayersSchool(): void
    {
        // Ankunftsdialog: nennt die Lehrkraft der eigenen Schule.
        $this->player(arrived: false);
        $dialogue = $this->data($this->call('POST', 'talk', ['npc' => 'vaelorian']))['dialogue'];
        $texts = [];
        while ($dialogue !== null) {
            $texts[] = $dialogue['text'];
            $dialogue = $this->data($this->call('POST', 'choose', ['npc' => 'vaelorian', 'node' => $dialogue['node'], 'choice' => $dialogue['choices'][0]['id']]))['dialogue'];
        }
        self::assertStringContainsString('Professor Voltrix', implode(' ', $texts));
        self::assertStringNotContainsString('{teacher}', implode(' ', $texts));

        // Gespräch ohne Ankunftsdialog (z. B. vorzeitig geschlossen): der bisherige Weg nennt sie ebenfalls.
        $this->player('zweite@arcantis.test', 'Tamo Weide');
        $this->placeAt('arcantis.plaza', 6.5, 9.5);
        $dialogue = $this->data($this->call('POST', 'talk', ['npc' => 'vaelorian']))['dialogue'];
        foreach (['intro', 'why'] as $node) {
            self::assertSame($node, $dialogue['node']);
            $dialogue = $this->data($this->call('POST', 'choose', ['npc' => 'vaelorian', 'node' => $node, 'choice' => 0]))['dialogue'];
        }
        self::assertSame('school', $dialogue['node']);
        self::assertStringContainsString('Du trägst die Farben von Tempest. Professor Voltrix erwartet dich', $dialogue['text']);
        self::assertStringNotContainsString('{teacher}', $dialogue['text']);
    }

    public function testTeacherRecognisesOnlyStudentsOfOwnSchool(): void
    {
        $this->player(); // Tempest
        // Fremde Lehrkraft (Inferno): kein own_student, auch nicht über manipulierte Eingaben.
        $this->placeAt('arcantis.school_hall', 2.5, 3.5);
        $dialogue = $this->data($this->call('POST', 'talk', ['npc' => 'emberlyn', 'school' => 'inferno']))['dialogue'];
        self::assertSame('intro', $dialogue['node']);
        self::assertSame('Magistra Emberlyn', $dialogue['speaker']);
        self::assertNotContains(2, array_column($dialogue['choices'], 'id'));
        self::assertSame('invalid_choice', $this->data($this->call('POST', 'choose', ['npc' => 'emberlyn', 'node' => 'intro', 'choice' => 2, 'school' => 'inferno']), 400)['code']);
        $this->converse('emberlyn');
        self::assertNotContains('met_teacher', $this->data($this->call('GET', 'state'))['flags']);

        // Eigene Lehrkraft (Tempest): begrüßt zuerst als Schülerin und setzt met_teacher.
        $this->placeAt('arcantis.school_hall', 10.5, 3.5);
        $dialogue = $this->data($this->call('POST', 'talk', ['npc' => 'voltrix']))['dialogue'];
        self::assertSame('own_student', $dialogue['node']);
        self::assertSame('Professor Voltrix', $dialogue['speaker']);
        $last = $this->converse('voltrix');
        self::assertContains('met_teacher', $last['flags']);

        // Danach normales Gespräch; der Weg zu own_student bleibt nur für die eigene Schule offen.
        $dialogue = $this->data($this->call('POST', 'talk', ['npc' => 'voltrix']))['dialogue'];
        self::assertSame('intro', $dialogue['node']);
        self::assertContains(2, array_column($dialogue['choices'], 'id'));
        $next = $this->data($this->call('POST', 'choose', ['npc' => 'voltrix', 'node' => 'intro', 'choice' => 2]))['dialogue'];
        self::assertSame('own_student', $next['node']);
    }

    public function testEveryTeacherStandsOnTheSchoolHallAndCanBeAddressed(): void
    {
        $this->player();
        $schools = \Arcantis\Domain\Content\SharedData::load('schools')['schools'];
        $teachers = ['inferno' => 'emberlyn', 'frost' => 'cryon', 'tempest' => 'voltrix', 'nature' => 'sylvara',
            'umbra' => 'nocthar', 'celestial' => 'aurelia', 'astral' => 'astrion', 'chronos' => 'aevar'];
        foreach ($schools as $i => $school) {
            $this->placeAt('arcantis.school_hall', 2.5 + 4 * $i, 3.5);
            $dialogue = $this->data($this->call('POST', 'talk', ['npc' => $teachers[$school['key']]]))['dialogue'];
            self::assertSame($school['teacher'], $dialogue['speaker']);
            self::assertSame($school['key'] === 'tempest' ? 'own_student' : 'intro', $dialogue['node']);
        }
    }

    public function testNoEndpointGrantsGold(): void
    {
        foreach ($this->app->routePaths() as $path) {
            self::assertDoesNotMatchRegularExpression('/gold|wallet|currency/i', $path);
        }
    }

    /**
     * Setzt den Zähler eines Welt-Ratenlimits (Fenster 60 s, Schlüssel wie im WorldController) auf $hits –
     * so bleibt der Test schnell, statt hunderte Anfragen zu schicken. Die Tests stellen die FakeClock vorher mit
     * alignToWindow(60) an den Anfang eines Fensters; ihre Pausen (≤ 2,5 s) bleiben so sicher im selben Fenster.
     */
    private function fillWorldBucket(string $bucket, int $hits): void
    {
        $accountId = (int) self::connection()->scalar('SELECT id FROM accounts WHERE email = ?', ['welt@arcantis.test']);
        $window = intdiv($this->clock->timestamp(), 60) * 60;
        self::connection()->run(
            'INSERT INTO rate_limits (bucket_key, window_start, hits) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE hits = VALUES(hits)',
            [hash('sha256', 'world-' . $bucket . ':' . $accountId), $window, $hits],
        );
    }

    private function assertRateLimited(Response $res): void
    {
        self::assertSame(429, $res->status, $res->body);
        self::assertSame('rate_limited', self::body($res)['error']['code']);
    }

    public function testActionBucketAllows120PerMinuteThen429ForAllActions(): void
    {
        $this->clock->alignToWindow(60);
        $this->player();
        $this->fillWorldBucket('action', 119);
        // Die 120. Aktion der Minute geht noch durch …
        $this->data($this->call('POST', 'arrival-complete', []));
        // … jede weitere Aktion teilt sich denselben Eimer und wird abgelehnt – vor jeder Spiellogik.
        $this->assertRateLimited($this->call('POST', 'talk', ['npc' => 'vaelorian']));
        $this->assertRateLimited($this->call('POST', 'discover', ['key' => 'plaza_fountain']));
        $this->assertRateLimited($this->call('POST', 'portal', ['portal' => 'to_entrance']));
        $this->assertRateLimited($this->call('POST', 'choose', ['npc' => 'vaelorian', 'node' => 'start', 'choice' => 1]));
        $this->assertRateLimited($this->call('POST', 'prolog-complete', []));
        $this->assertRateLimited($this->call('POST', 'arrival-complete', []));
        $state = $this->data($this->call('GET', 'state'));
        self::assertNotContains('discovered:plaza_fountain', $state['flags'], 'abgelehnte Entdeckung hat nichts gesetzt');
        self::assertSame(0, (int) self::connection()->scalar('SELECT COUNT(*) FROM anti_cheat_events WHERE character_id = ?', [$this->charId]));
        // Ein anderer Eimer ist unabhängig: state und sync antworten weiter.
        $this->data($this->call('POST', 'sync', ['map' => 'arcantis.plaza', 'path' => [], 'dir' => 's']));
        // Nach Ablauf des Fensters ist der Eimer wieder leer.
        $this->clock->advance(60);
        $this->data($this->call('POST', 'arrival-complete', []));
    }

    public function testSyncBucketAllows240PerMinuteThen429WithoutMoving(): void
    {
        $this->clock->alignToWindow(60);
        $this->player();
        $before = $this->data($this->call('GET', 'state'))['position'];
        $this->fillWorldBucket('sync', 239);
        $this->data($this->call('POST', 'sync', ['map' => 'arcantis.plaza', 'path' => [], 'dir' => 's']));
        $this->clock->advance(self::PAUSE);
        $this->assertRateLimited($this->call('POST', 'sync', ['map' => 'arcantis.plaza', 'path' => [[(float) $before['x'] + 1.0, (float) $before['y']]], 'dir' => 'e']));
        $after = $this->data($this->call('GET', 'state'))['position'];
        self::assertSame([$before['x'], $before['y']], [$after['x'], $after['y']], 'abgelehnter Sync bewegt die Figur nicht');
        $this->clock->advance(60);
        $this->data($this->call('POST', 'sync', ['map' => 'arcantis.plaza', 'path' => [], 'dir' => 's']));
    }

    public function testStateBucketAllows60PerMinuteThen429(): void
    {
        $this->clock->alignToWindow(60);
        $this->player();
        $this->fillWorldBucket('state', 59);
        $this->data($this->call('GET', 'state'));
        $this->assertRateLimited($this->call('GET', 'state'));
        // Aktionen haben einen eigenen Eimer.
        $this->data($this->call('POST', 'arrival-complete', []));
        $this->clock->advance(60);
        $this->data($this->call('GET', 'state'));
    }
}
