<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

final class CharacterApiTest extends DbTestCase
{
    private const APPEARANCE = ['body' => 'average', 'skin' => 's3', 'face' => 'soft', 'eyes' => 'bright', 'eyeColor' => 'green',
        'hair' => 'tousled', 'hairColor' => 'copper', 'outfit' => 'novice', 'robeColor' => 'arcane'];

    private function login(string $email): string
    {
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => $email, 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        return self::sessionCookie($res);
    }

    /** @param array<string, mixed> $overrides */
    private function create(string $sid, string $name, array $overrides = []): \Arcantis\Kernel\Response
    {
        return $this->request('POST', '/api/v1/characters', array_merge(['name' => $name, 'school' => 'tempest', 'appearance' => self::APPEARANCE], $overrides), ['arc_sid' => $sid]);
    }

    public function testCreateListSelect(): void
    {
        $sid = $this->login('a@arcantis.test');
        $res = $this->create($sid, 'Mira Sternwind');
        self::assertSame(201, $res->status, $res->body);
        $char = self::body($res)['data']['character'];
        self::assertSame('Mira Sternwind', $char['name']);
        self::assertSame(1, $char['level']);
        self::assertSame(self::APPEARANCE, $char['appearance']);

        $list = self::body($this->request('GET', '/api/v1/characters', null, ['arc_sid' => $sid]))['data'];
        self::assertCount(1, $list['characters']);
        self::assertSame(3, $list['slots']);

        self::assertSame(200, $this->request('POST', '/api/v1/characters/' . $char['id'] . '/select', [], ['arc_sid' => $sid])->status);
        $list = self::body($this->request('GET', '/api/v1/characters', null, ['arc_sid' => $sid]))['data'];
        self::assertSame($char['id'], $list['lastCharacterId']);
    }

    /** M3-B: Jede neue Figur kennt ab Anlage ihren Stufe-1-Grundzauber (character_spells, Quelle level1). */
    public function testCreateUnlocksBasicSpell(): void
    {
        $sid = $this->login('a@arcantis.test');
        foreach (['tempest' => 'tempest.blitzschlag', 'nature' => 'nature.lebensfunke'] as $school => $spell) {
            $res = $this->create($sid, 'Zauber ' . ucfirst($school), ['school' => $school]);
            self::assertSame(201, $res->status, $res->body);
            $id = (int) self::body($res)['data']['character']['id'];
            self::assertSame(
                [['spell_key' => $spell, 'source' => 'level1']],
                self::connection()->all('SELECT spell_key, source FROM character_spells WHERE character_id = ?', [$id]),
            );
        }
    }

    public function testRejectsInvalidSchoolAndAppearance(): void
    {
        $sid = $this->login('a@arcantis.test');
        $res = $this->create($sid, 'Valide', ['school' => 'necromancy', 'appearance' => ['skin' => '#000000'] + self::APPEARANCE]);
        self::assertSame(400, $res->status);
        $details = self::body($res)['error']['details'];
        self::assertArrayHasKey('school', $details);
        self::assertArrayHasKey('appearance.skin', $details);
    }

    public function testNamesAreUniqueCaseInsensitive(): void
    {
        $this->create($this->login('a@arcantis.test'), 'Liora');
        $res = $this->create($this->login('b@arcantis.test'), 'liora');
        self::assertSame(400, $res->status);
        self::assertSame('Dieser Name ist bereits vergeben.', self::body($res)['error']['details']['name']);
    }

    public function testSlotLimitIsServerConfigurable(): void
    {
        $sid = $this->login('a@arcantis.test');
        $this->app->settings->set('character.slots', 2);
        self::assertSame(201, $this->create($sid, 'Erster')->status);
        self::assertSame(201, $this->create($sid, 'Zweiter')->status);
        $res = $this->create($sid, 'Dritter');
        self::assertSame(409, $res->status);
        self::assertSame('slots_full', self::body($res)['error']['code']);
    }

    public function testPremiumGetsBonusSlots(): void
    {
        $sid = $this->login('p@arcantis.test');
        self::connection()->run("UPDATE accounts SET role_id = 5 WHERE email = 'p@arcantis.test'");
        $list = self::body($this->request('GET', '/api/v1/characters', null, ['arc_sid' => $sid]))['data'];
        self::assertSame(5, $list['slots']);
    }

    public function testCannotTouchForeignCharacters(): void
    {
        $owner = $this->login('owner@arcantis.test');
        $id = self::body($this->create($owner, 'Eigentum'))['data']['character']['id'];
        $thief = $this->login('thief@arcantis.test');
        self::assertSame(404, $this->request('POST', "/api/v1/characters/{$id}/select", [], ['arc_sid' => $thief])->status);
        self::assertSame(404, $this->request('POST', "/api/v1/characters/{$id}/delete", ['confirmName' => 'Eigentum'], ['arc_sid' => $thief])->status);
        self::assertSame(0, count(self::body($this->request('GET', '/api/v1/characters', null, ['arc_sid' => $thief]))['data']['characters']));
    }

    public function testDeleteRequiresNameConfirmationAndFreesName(): void
    {
        $sid = $this->login('a@arcantis.test');
        $id = self::body($this->create($sid, 'Kurzlebig'))['data']['character']['id'];
        $bad = $this->request('POST', "/api/v1/characters/{$id}/delete", ['confirmName' => 'Falsch'], ['arc_sid' => $sid]);
        self::assertSame(400, $bad->status);
        self::assertSame(200, $this->request('POST', "/api/v1/characters/{$id}/delete", ['confirmName' => 'kurzlebig'], ['arc_sid' => $sid])->status);
        self::assertSame(0, count(self::body($this->request('GET', '/api/v1/characters', null, ['arc_sid' => $sid]))['data']['characters']));
        // Daten bleiben für Support erhalten, Name ist wieder frei.
        self::assertSame('Kurzlebig', self::connection()->scalar('SELECT deleted_name FROM characters WHERE id = ?', [$id]));
        self::assertSame(201, $this->create($sid, 'Kurzlebig')->status);
    }

    public function testRequiresLogin(): void
    {
        self::assertSame(401, $this->request('GET', '/api/v1/characters')->status);
        self::assertSame(401, $this->request('GET', '/api/v1/characters', null, ['arc_sid' => 'erfunden'])->status);
    }
}
