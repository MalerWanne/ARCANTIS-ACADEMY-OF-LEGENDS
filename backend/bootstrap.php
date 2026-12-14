<?php

declare(strict_types=1);

/**
 * ARCANTIS Backend-Bootstrap.
 * Kein Composer zur Laufzeit nötig: eigener PSR-4-Autoloader.
 */

define('ARCANTIS_ROOT', dirname(__DIR__));
define('ARCANTIS_VERSION', '0.3.0-m2q');

spl_autoload_register(static function (string $class): void {
    $prefix = 'Arcantis\\';
    if (!str_starts_with($class, $prefix)) {
        return;
    }
    $relative = substr($class, strlen($prefix));
    if (str_starts_with($relative, 'Tests\\')) {
        $file = __DIR__ . '/tests/' . str_replace('\\', '/', substr($relative, 6)) . '.php';
    } else {
        $file = __DIR__ . '/src/' . str_replace('\\', '/', $relative) . '.php';
    }
    if (is_file($file)) {
        require $file;
    }
});

date_default_timezone_set('UTC');
mb_internal_encoding('UTF-8');
