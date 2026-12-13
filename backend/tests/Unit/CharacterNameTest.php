<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit;

use Arcantis\Domain\Character\CharacterService;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class CharacterNameTest extends TestCase
{
    /** @return list<array{string}> */
    public static function valid(): array
    {
        return [['Liora'], ['Ælfrida'], ['Jörg'], ['Mira Sternwind'], ["O'Brien"], ['Kai-Lun']];
    }

    /** @return list<array{string}> */
    public static function invalid(): array
    {
        return [['Al'], ['EinSehrLangerNameXYZ'], ['Ma--x'], ['Max1'], ['-Max'], ['GameMaster'], ['Admin'], ['Der Admin Kai'], ['Vaelorian'], ['A B C'], ['Max😀'], ['Иван']];
    }

    #[DataProvider('valid')]
    public function testValidNames(string $name): void
    {
        self::assertNull(CharacterService::nameError(CharacterService::normalizeName($name)), $name);
    }

    #[DataProvider('invalid')]
    public function testInvalidNames(string $name): void
    {
        self::assertNotNull(CharacterService::nameError(CharacterService::normalizeName($name)), $name);
    }
}
