<?php

declare(strict_types=1);

namespace Arcantis\Kernel;

final class Response
{
    /** @var list<string> fertige Set-Cookie-Header */
    private array $cookies = [];

    /** @param array<string, string> $headers */
    public function __construct(
        public int $status = 200,
        public string $body = '',
        public array $headers = [],
    ) {
    }

    public static function json(mixed $data, int $status = 200): self
    {
        $body = json_encode(['ok' => $status < 400, 'data' => $data], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        return new self($status, $body, ['Content-Type' => 'application/json; charset=utf-8']);
    }

    /** @param array<string, mixed> $details */
    public static function error(int $status, string $code, string $message, array $details = []): self
    {
        $error = ['code' => $code, 'message' => $message];
        if ($details !== []) {
            $error['details'] = $details;
        }
        $body = json_encode(['ok' => false, 'error' => $error], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        return new self($status, $body, ['Content-Type' => 'application/json; charset=utf-8']);
    }

    /** @param array{expires?: int, httpOnly?: bool, sameSite?: string, secure?: bool, path?: string} $opts */
    public function withCookie(string $name, string $value, array $opts = []): self
    {
        $parts = [rawurlencode($name) . '=' . rawurlencode($value)];
        $parts[] = 'Path=' . ($opts['path'] ?? '/');
        if (isset($opts['expires'])) {
            $parts[] = 'Expires=' . gmdate('D, d M Y H:i:s', $opts['expires']) . ' GMT';
            $parts[] = 'Max-Age=' . max(0, $opts['expires'] - time());
        }
        if ($opts['secure'] ?? false) {
            $parts[] = 'Secure';
        }
        if ($opts['httpOnly'] ?? true) {
            $parts[] = 'HttpOnly';
        }
        $parts[] = 'SameSite=' . ($opts['sameSite'] ?? 'Lax');
        $this->cookies[] = implode('; ', $parts);
        return $this;
    }

    /** @return list<string> */
    public function cookies(): array
    {
        return $this->cookies;
    }

    public function send(): void
    {
        http_response_code($this->status);
        foreach ($this->headers as $name => $value) {
            header($name . ': ' . $value);
        }
        foreach ($this->cookies as $cookie) {
            header('Set-Cookie: ' . $cookie, false);
        }
        echo $this->body;
    }
}
