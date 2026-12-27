<?php

declare(strict_types=1);

// Nur für lokale E2E-Tests (M3-C Task 25, Ergebnis-Bildschirme). Läuft ausschließlich über die Shell, nie über den
// Webserver, und nur für Testaccounts (e2e-…@arcantis.test). Aufruf: php e2e/fixtures/battle-result.php <email> <modus>
//   xp-edge        EP der Figur auf 1 unter die nächste Stufe (Stufenaufstieg mit dem nächsten Sieg)
//   enemy-weak     laufender Kampf: Gegner auf 1 LP (der nächste Treffer entscheidet, Sieg über den echten Ablauf)
//   player-weak    laufender Kampf: Spielerin 1 LP und Gift (stirbt beim nächsten Rundenbeginn → echte Niederlage)
//   cron-victory   laufender Kampf: Gegner 1 LP und Gift, Rundenfrist seit einer Stunde abgelaufen, danach der echte
//                  Nachhol-Lauf (CombatRecovery::sweep wie cron:run) → Sieg ohne Anfrage, Belohnung ausstehend (E1)
// Wächter vor dem Laden des Kerns: über einen Webserver aufgerufen, passiert nichts.
if (PHP_SAPI !== 'cli') {
    exit(1);
}
require dirname(__DIR__, 2) . '/backend/bootstrap.php';

use Arcantis\Domain\Content\SharedData;
use Arcantis\Infra\Config;
use Arcantis\Kernel\App;

$email = strtolower($argv[1] ?? '');
$mode = $argv[2] ?? '';
if (!str_ends_with($email, '@arcantis.test') || !str_starts_with($email, 'e2e-') || !in_array($mode, ['xp-edge', 'enemy-weak', 'player-weak', 'cron-victory'], true)) {
    fwrite(STDERR, "Nur für E2E-Testaccounts (e2e-…@arcantis.test) mit Modus xp-edge|enemy-weak|player-weak|cron-victory.\n");
    exit(1);
}
$app = new App(Config::load());
if ($mode === 'xp-edge') {
    $curve = SharedData::load('stats')['xpCurve'];
    $chars = $app->db->all('SELECT c.id, c.level FROM characters c JOIN accounts a ON a.id = c.account_id WHERE a.email = ?', [$email]);
    foreach ($chars as $c) {
        $next = is_array($curve) ? ($curve[(int) $c['level']] ?? null) : null;
        if (is_int($next)) {
            $app->db->run('UPDATE characters SET xp = ? WHERE id = ?', [$next - 1, $c['id']]);
        }
    }
    echo count($chars);
    exit(0);
}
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
if (!is_array($state) || !is_array($state['participants'] ?? null)) {
    fwrite(STDERR, "Kampfzustand unlesbar.\n");
    exit(1);
}
$poison = static fn (int $source): array => ['key' => 'poison', 'turns' => 3, 'stacks' => 1, 'sourceSlot' => $source, 'order' => 900,
    'value' => 50, 'school' => null, 'ticks' => 0];
foreach ($state['participants'] as $i => $p) {
    $enemy = ($p['team'] ?? '') === 'enemy';
    if ($enemy && $mode !== 'player-weak') {
        $state['participants'][$i]['hp'] = 1;
        if ($mode === 'cron-victory') {
            $state['participants'][$i]['statuses'][] = $poison(0);
        }
    }
    if (!$enemy && $mode === 'player-weak') {
        $state['participants'][$i]['hp'] = 1;
        $state['participants'][$i]['statuses'][] = $poison(1);
    }
}
if ($mode !== 'cron-victory') {
    $app->db->run('UPDATE combat_sessions SET state = ? WHERE id = ?', [json_encode($state), $row['id']]);
    echo 'ok';
    exit(0);
}
// Frist abgelaufen: Runde vor einer Stunde geöffnet.
$state['roundOpenedAtMs'] = (int) ($state['roundOpenedAtMs'] ?? 0) - 3_600_000;
// Ältester Eintrag der Nachhol-Reihenfolge (ORDER BY updated_at): Der Lauf mit Grenze 1 erfasst genau diesen Kampf, auch
// wenn die lokale Testdatenbank viele liegengebliebene Kämpfe früherer Läufe enthält.
$app->db->run(
    "UPDATE combat_sessions SET state = ?, deadline_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 HOUR), updated_at = '2000-01-01 00:00:00.000' WHERE id = ?",
    [json_encode($state), $row['id']],
);
echo json_encode($app->combatRecovery()->sweep(1));
