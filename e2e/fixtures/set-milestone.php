<?php

declare(strict_types=1);

// Nur für lokale E2E-Tests: trägt allen Figuren eines Testaccounts (e2e-…@arcantis.test) einen Meilenstein ein, z. B.
// `tutorial.combat` als Voraussetzung des Bosskampfs im Boss-Spec (M3-C Task 24). Nur bekannte Meilensteine; läuft
// ausschließlich über die Shell, nie über den Webserver.
// Aufruf: php e2e/fixtures/set-milestone.php <email> <meilenstein>
// Wächter vor dem Laden des Kerns: über einen Webserver aufgerufen, passiert nichts.
if (PHP_SAPI !== 'cli') {
    exit(1);
}
require dirname(__DIR__, 2) . '/backend/bootstrap.php';

use Arcantis\Infra\Config;
use Arcantis\Kernel\App;

$email = strtolower($argv[1] ?? '');
$milestone = $argv[2] ?? '';
if (!str_ends_with($email, '@arcantis.test') || !str_starts_with($email, 'e2e-') || !in_array($milestone, ['tutorial.combat'], true)) {
    fwrite(STDERR, "Nur für E2E-Testaccounts (e2e-…@arcantis.test) und den Meilenstein tutorial.combat.\n");
    exit(1);
}
$app = new App(Config::load());
$ids = array_column($app->db->all('SELECT c.id FROM characters c JOIN accounts a ON a.id = c.account_id WHERE a.email = ?', [$email]), 'id');
if ($ids === []) {
    fwrite(STDERR, "Keine Figur gefunden.\n");
    exit(1);
}
foreach ($ids as $id) {
    $app->db->run(
        'INSERT IGNORE INTO character_milestones (character_id, milestone_key, source, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))',
        [$id, $milestone, 'e2e'],
    );
}
echo count($ids);
