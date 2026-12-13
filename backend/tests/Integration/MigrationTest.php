<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Infra\Migrator;

final class MigrationTest extends DbTestCase
{
    public function testRollbackAndReapply(): void
    {
        $m = new Migrator(self::connection(), ARCANTIS_ROOT . '/database/migrations');
        self::assertSame($m->available(), $m->applied());
        $last = $m->rollback();
        self::assertNotNull($last);
        self::assertNotContains($last, $m->applied());
        self::assertSame([$last], $m->migrate());
        self::assertSame($m->available(), $m->applied());
    }
}
