<?php

declare(strict_types=1);

// Nur für den E2E-Gate-Ausschnitt (M3-C Task 16, Entscheidung E3): zweite lokale API-Instanz (Port 8081), die über
// ARCANTIS_CONFIG diese Datei statt config/config.php lädt. Sie übernimmt die lokale Installation (Datenbank, Schlüssel –
// nichts davon steht hier) und ändert nur:
//   - paths.content → Testinhalt backend/tests/Support/fixtures/content-gate/ (Feuergeist an einem Spawn der Trainingsarena),
//   - app.env testing → der Kopf X-Arcantis-Test-Seed gilt (fester Kampf-Seed, CombatService::testSeedAllowed),
//   - Herkunft http://127.0.0.1:5174 (eigener Vite-Server des Gates).
// Produktion und die reguläre Entwicklungsinstanz (config/config.php, Port 8080) bleiben unberührt. Die Datei liegt
// außerhalb des DocumentRoots (public/) und ist nie über den Webserver erreichbar.
$root = dirname(__DIR__, 2);
$base = require $root . '/config/config.php';
if (!is_array($base)) {
    throw new RuntimeException('config/config.php fehlt – lokale Installation nötig.');
}
$base['app']['env'] = 'testing';
$base['app']['url'] = 'http://127.0.0.1:5174';
$base['app']['allowed_origins'] = ['http://127.0.0.1:5174'];
$base['paths']['content'] = $root . '/backend/tests/Support/fixtures/content-gate';
return $base;
