<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

/** Der gespeicherte Kampfzustand ist unvollständig oder widersprüchlich (führt zu aborted + anti_cheat combat_invalid). */
final class CorruptStateException extends \RuntimeException
{
}
