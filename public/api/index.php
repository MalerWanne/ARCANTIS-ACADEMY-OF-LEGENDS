<?php

declare(strict_types=1);

// Öffentlicher Front Controller. Sämtliche Logik liegt außerhalb des DocumentRoots.
require dirname(__DIR__, 2) . '/backend/bootstrap.php';

use Arcantis\Infra\Config;
use Arcantis\Kernel\App;
use Arcantis\Kernel\Request;
use Arcantis\Kernel\Response;

try {
    $app = new App(Config::load());
    $app->handle(Request::fromGlobals())->send();
} catch (\Throwable $e) {
    error_log('[arcantis] bootstrap failure: ' . $e->getMessage());
    Response::error(503, 'unavailable', 'Der Spielserver ist gerade nicht erreichbar.')->send();
}
