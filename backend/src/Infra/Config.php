<?php

declare(strict_types=1);

namespace Arcantis\Infra;

/** Lesezugriff auf config/config.php (vom Installer erzeugt, nie im Repository). */
final class Config
{
    /** @param array<string, mixed> $values */
    public function __construct(private readonly array $values)
    {
    }

    public static function load(?string $file = null): self
    {
        $file ??= (getenv('ARCANTIS_CONFIG') ?: ARCANTIS_ROOT . '/config/config.php');
        if (!is_file($file)) {
            throw new \RuntimeException('Konfiguration fehlt. Bitte "php backend/bin/arcantis install" ausführen.');
        }
        $values = require $file;
        if (!is_array($values)) {
            throw new \RuntimeException('Konfigurationsdatei muss ein Array zurückgeben.');
        }
        return new self($values);
    }

    public function get(string $path, mixed $default = null): mixed
    {
        $node = $this->values;
        foreach (explode('.', $path) as $key) {
            if (!is_array($node) || !array_key_exists($key, $node)) {
                return $default;
            }
            $node = $node[$key];
        }
        return $node;
    }

    public function string(string $path, string $default = ''): string
    {
        $v = $this->get($path, $default);
        return is_scalar($v) ? (string) $v : $default;
    }

    public function bool(string $path, bool $default = false): bool
    {
        return (bool) $this->get($path, $default);
    }
}
