<?php

declare(strict_types=1);

// Nur für lokale E2E-Tests: setzt die Stufe aller Figuren eines Testaccounts (e2e-…@arcantis.test), z. B. Stufe 3 für
// den Gate-Ausschnitt (M3-C Task 16). Läuft ausschließlich über die Shell, nie über den Webserver.
// Aufruf: php e2e/fixtures/set-level.php <email> <stufe>
// Wächter vor dem Laden des Kerns: über einen Webserver aufgerufen, passiert nichts.
if (PHP_SAPI !== 'cli') {
    exit(1);
}
require dirname(__DIR__, 2) . '/backend/bootstrap.php';

use Arcantis\Infra\Config;
use Arcantis\Domain\Content\SharedData;
use Arcantis\Kernel\App;

$email = strtolower($argv[1] ?? '');
$level = (int) ($argv[2] ?? 0);
if (!str_ends_with($email, '@arcantis.test') || !str_starts_with($email, 'e2e-') || $level < 1 || $level > 10) {
    fwrite(STDERR, "Nur für E2E-Testaccounts (e2e-…@arcantis.test) mit Stufe 1–10.\n");
    exit(1);
}
$app = new App(Config::load());
$ids = array_column($app->db->all('SELECT c.id FROM characters c JOIN accounts a ON a.id = c.account_id WHERE a.email = ?', [$email]), 'id');
if ($ids === []) {
    fwrite(STDERR, "Keine Figur gefunden.\n");
    exit(1);
}
// XP an den Beginn der Stufe (shared/data/stats.json, xpCurve), damit die Erfahrungsleiste stimmig ist.
$curve = SharedData::load('stats')['xpCurve'];
$xp = is_array($curve) && is_int($curve[$level - 1] ?? null) ? $curve[$level - 1] : 0;
foreach ($ids as $id) {
    $app->db->run('UPDATE characters SET level = ?, xp = GREATEST(xp, ?) WHERE id = ?', [$level, $xp, $id]);
}
echo count($ids);
