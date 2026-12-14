<?php

// Nur für die lokale Entwicklung mit "php -S" – nicht Teil des Produktionsbetriebs.
$path = (string) parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH);
if (str_starts_with($path, '/api/')) {
    require __DIR__ . '/api/index.php';
    return true;
}
if ($path !== '/' && is_file(__DIR__ . $path)) {
    return false;
}
readfile(__DIR__ . '/index.html');
return true;
