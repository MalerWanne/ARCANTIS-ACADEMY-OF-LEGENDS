<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit;

use Arcantis\Domain\World\MapGrid;
use PHPUnit\Framework\TestCase;

/** Karten mit Prop-Objekten (Sprite über mehreren Feldern) müssen dieselbe Kollision liefern wie ohne. */
final class MapGridTest extends TestCase
{
    /** @return array<string, array{string}> */
    public static function maps(): array
    {
        $out = [];
        foreach (glob(dirname(__DIR__, 3) . '/content/maps/*.json') ?: [] as $file) {
            $out[basename($file)] = [$file];
        }
        return $out;
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('maps')]
    public function testPropObjectsDoNotChangeCollision(string $file): void
    {
        /** @var array<string, mixed> $json */
        $json = json_decode((string) file_get_contents($file), true, 512, JSON_THROW_ON_ERROR);
        $with = MapGrid::fromTiled($json);

        $stripped = $json;
        $props = 0;
        foreach ($stripped['layers'] as $i => $layer) {
            if (($layer['type'] ?? '') !== 'objectgroup') {
                continue;
            }
            $kept = [];
            foreach ($layer['objects'] as $obj) {
                if (($obj['type'] ?? '') === 'prop') {
                    $props++;
                    continue;
                }
                $kept[] = $obj;
            }
            $stripped['layers'][$i]['objects'] = $kept;
        }
        self::assertGreaterThan(0, $props, 'jede Karte hat mindestens ein Prop');
        $without = MapGrid::fromTiled($stripped);

        self::assertSame(array_keys($without->portals), array_keys($with->portals));
        self::assertSame(array_keys($without->spawns), array_keys($with->spawns));
        for ($y = 0; $y < $with->height; $y++) {
            for ($x = 0; $x < $with->width; $x++) {
                self::assertSame($without->isWalkable($x + 0.5, $y + 0.5), $with->isWalkable($x + 0.5, $y + 0.5), "Feld $x,$y");
            }
        }
    }
}
