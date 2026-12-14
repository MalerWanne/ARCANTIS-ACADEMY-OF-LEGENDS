<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit;

use Arcantis\Kernel\HttpException;
use Arcantis\Kernel\Router;
use PHPUnit\Framework\TestCase;

final class RouterTest extends TestCase
{
    public function testMatchesParamsAndAuthFlag(): void
    {
        $r = new Router();
        $r->add('POST', '/api/v1/characters/{id}/select', static fn () => null, true);
        $m = $r->match('POST', '/api/v1/characters/42/select');
        self::assertSame(['id' => '42'], $m['params']);
        self::assertTrue($m['auth']);
    }

    public function testRejectsNonNumericIdsAndWrongMethods(): void
    {
        $r = new Router();
        $r->add('POST', '/api/v1/characters/{id}/select', static fn () => null, true);
        try {
            $r->match('GET', '/api/v1/characters/42/select');
            self::fail('405 erwartet');
        } catch (HttpException $e) {
            self::assertSame(405, $e->status);
        }
        $this->expectException(HttpException::class);
        $r->match('POST', '/api/v1/characters/1%20OR%201/select');
    }
}
