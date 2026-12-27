<?php

declare(strict_types=1);

// Nur für lokale E2E-Tests (M3-C Task 26, Notausgang E2). Läuft ausschließlich über die Shell, nie über den Webserver,
// und nur für Testaccounts (e2e-…@arcantis.test). Aufruf: php e2e/fixtures/corrupt-combat.php <email>
// Verstellt die Rundennummer der Sitzungszeile des laufenden Kampfes, sodass der gespeicherte Zustand ihr widerspricht
// (CombatRepository::loadState → CorruptStateException). Der Server meldet den Kampf daraufhin selbst als nicht
// ladbar (GET combat/state invalid); POST combat/abandon beendet ihn als combat_invalid.
// Wächter vor dem Laden des Kerns: über einen Webserver aufgerufen, passiert nichts.
if (PHP_SAPI !== 'cli') {
    exit(1);
}
require dirname(__DIR__, 2) . '/backend/bootstrap.php';

use Arcantis\Infra\Config;
use Arcantis\Kernel\App;

$email = strtolower($argv[1] ?? '');
if (!str_ends_with($email, '@arcantis.test') || !str_starts_with($email, 'e2e-')) {
    fwrite(STDERR, "Nur für E2E-Testaccounts (e2e-…@arcantis.test).\n");
    exit(1);
}
$app = new App(Config::load());
$id = $app->db->scalar(
    "SELECT s.id FROM combat_sessions s
       JOIN combat_participants p ON p.combat_id = s.id AND p.kind = 'character'
       JOIN characters c ON c.id = p.character_id
       JOIN accounts a ON a.id = c.account_id
      WHERE a.email = ? AND s.status = 'active' ORDER BY s.id DESC LIMIT 1",
    [$email],
);
if ($id === null) {
    fwrite(STDERR, "Kein laufender Kampf.\n");
    exit(1);
}
$app->db->run('UPDATE combat_sessions SET round = round + 50 WHERE id = ?', [$id]);
echo 'ok';
