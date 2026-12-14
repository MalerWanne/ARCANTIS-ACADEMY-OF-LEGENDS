<?php

declare(strict_types=1);

namespace Arcantis\Kernel;

/** Fachlicher Fehler mit HTTP-Status, stabilem Code und deutscher Nachricht. */
final class HttpException extends \RuntimeException
{
    /** @param array<string, mixed> $details */
    public function __construct(
        public readonly int $status,
        public readonly string $errorCode,
        string $message,
        public readonly array $details = [],
    ) {
        parent::__construct($message, $status);
    }

    /** @param array<string, mixed> $details */
    public static function badRequest(string $code, string $message, array $details = []): self
    {
        return new self(400, $code, $message, $details);
    }

    public static function unauthorized(string $message = 'Bitte melde dich an.'): self
    {
        return new self(401, 'unauthorized', $message);
    }

    public static function forbidden(string $message = 'Dafür fehlt dir die Berechtigung.'): self
    {
        return new self(403, 'forbidden', $message);
    }

    public static function notFound(string $message = 'Nicht gefunden.'): self
    {
        return new self(404, 'not_found', $message);
    }

    public static function conflict(string $code, string $message): self
    {
        return new self(409, $code, $message);
    }
}
