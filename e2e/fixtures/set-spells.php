<?php

declare(strict_types=1);

// Nur für lokale E2E-Tests: ersetzt die freigeschalteten Zauber aller Figuren eines Testaccounts (…@arcantis.test),
// damit ein Kampf ein festes Deck hat (z. B. nur Karten, die in Runde 1 noch nicht bezahlbar sind). Läuft
// ausschließlich über die Shell, nie über den Webserver. Aufruf: php e2e/fixtures/set-spells.php <email> <zauber>…
// Wächter vor dem Laden des Kerns: über einen Webserver aufgerufen, passiert nichts.
if (PHP_SAPI !== 'cli') {
    exit(1);
}
require dirname(__DIR__, 2) . '/backend/bootstrap.php';

use Arcantis\Infra\Config;
use Arcantis\Kernel\App;

$email = strtolower($argv[1] ?? '');
$spells = array_slice($argv, 2);
if (!str_ends_with($email, '@arcantis.test') || !str_starts_with($email, 'e2e-') || $spells === []) {
    fwrite(STDERR, "Nur für E2E-Testaccounts (e2e-…@arcantis.test) mit mindestens einem Zauber.\n");
    exit(1);
}
$app = new App(Config::load());
$ids = array_column($app->db->all('SELECT c.id FROM characters c JOIN accounts a ON a.id = c.account_id WHERE a.email = ?', [$email]), 'id');
if ($ids === []) {
    fwrite(STDERR, "Keine Figur gefunden.\n");
    exit(1);
}
foreach ($ids as $id) {
    $app->db->run('DELETE FROM character_spells WHERE character_id = ?', [$id]);
    foreach ($spells as $spell) {
        $app->db->run("INSERT INTO character_spells (character_id, spell_key, source, unlocked_at) VALUES (?, ?, 'e2e', UTC_TIMESTAMP(3))", [$id, $spell]);
    }
}
echo count($ids);
