<?php

declare(strict_types=1);

// Nur für lokale E2E-Tests (M3-C Task 26, Rückkehr mit POST combat/resume). Läuft ausschließlich über die Shell, nie
// über den Webserver, und nur für Testaccounts (e2e-…@arcantis.test). Aufruf: php e2e/fixtures/expire-round.php <email>
// Stellt die Uhr des laufenden Kampfes eine Stunde zurück (Runde vor einer Stunde geöffnet, Frist abgelaufen), als wäre
// die App so lange im Hintergrund gewesen. Nichts wird nachgeholt: das tut erst der nächste schreibende Kampfaufruf
// (CombatRecovery::catchUp in POST combat/resume) – GET combat/state allein schreibt nichts.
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
$row = $app->db->one(
    "SELECT s.id, s.state FROM combat_sessions s
       JOIN combat_participants p ON p.combat_id = s.id AND p.kind = 'character'
       JOIN characters c ON c.id = p.character_id
       JOIN accounts a ON a.id = c.account_id
      WHERE a.email = ? AND s.status = 'active' ORDER BY s.id DESC LIMIT 1",
    [$email],
);
if ($row === null) {
    fwrite(STDERR, "Kein laufender Kampf.\n");
    exit(1);
}
$state = json_decode((string) $row['state'], true);
if (!is_array($state)) {
    fwrite(STDERR, "Kampfzustand unlesbar.\n");
    exit(1);
}
$state['roundOpenedAtMs'] = (int) ($state['roundOpenedAtMs'] ?? 0) - 3_600_000;
$app->db->run(
    'UPDATE combat_sessions SET state = ?, deadline_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 HOUR) WHERE id = ?',
    [json_encode($state), $row['id']],
);
echo 'ok';
