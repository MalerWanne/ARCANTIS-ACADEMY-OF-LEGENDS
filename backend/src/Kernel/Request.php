<?php

declare(strict_types=1);

namespace Arcantis\Kernel;

final class Request
{
    /** @var array<string, string> */
    public array $params = [];

    /** @var array<string, mixed> Werte, die Middleware anhängt (z. B. auth). */
    public array $attributes = [];

    /**
     * @param array<string, string> $headers  Header-Namen in Kleinbuchstaben
     * @param array<string, string> $cookies
     * @param array<string, mixed>  $query
     */
    public function __construct(
        public readonly string $method,
        public readonly string $path,
        public readonly array $headers,
        public readonly array $cookies,
        public readonly array $query,
        public readonly string $rawBody,
        public readonly string $ip,
    ) {
    }

    public static function fromGlobals(): self
    {
        $headers = [];
        foreach ($_SERVER as $key => $value) {
            if (str_starts_with($key, 'HTTP_')) {
                $headers[strtolower(str_replace('_', '-', substr($key, 5)))] = (string) $value;
            }
        }
        if (isset($_SERVER['CONTENT_TYPE'])) {
            $headers['content-type'] = (string) $_SERVER['CONTENT_TYPE'];
        }
        $uri = (string) ($_SERVER['REQUEST_URI'] ?? '/');
        $path = (string) parse_url($uri, PHP_URL_PATH);
        $body = (string) file_get_contents('php://input', false, null, 0, 65536);

        return new self(
            strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET')),
            rtrim($path, '/') ?: '/',
            $headers,
            array_map('strval', $_COOKIE),
            $_GET,
            $body,
            (string) ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0'),
        );
    }

    public function header(string $name): ?string
    {
        return $this->headers[strtolower($name)] ?? null;
    }

    /** @return array<string, mixed> */
    public function json(): array
    {
        if ($this->rawBody === '') {
            return [];
        }
        try {
            $data = json_decode($this->rawBody, true, 16, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            throw HttpException::badRequest('invalid_json', 'Die Anfrage ist kein gültiges JSON.');
        }
        if (!is_array($data)) {
            throw HttpException::badRequest('invalid_json', 'Die Anfrage muss ein JSON-Objekt sein.');
        }
        return $data;
    }
}
