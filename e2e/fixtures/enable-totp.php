<?php

declare(strict_types=1);

// Nur für lokale E2E-Tests: hinterlegt für einen Testaccount (…@arcantis.test) ein TOTP-Geheimnis
// und gibt es aus. Läuft ausschließlich über die Shell, nie über den Webserver.
// Wächter vor dem Laden des Kerns: über einen Webserver aufgerufen, passiert nichts.
if (PHP_SAPI !== 'cli') {
    exit(1);
}
require dirname(__DIR__, 2) . '/backend/bootstrap.php';

use Arcantis\Domain\Security\Totp;
use Arcantis\Infra\Config;
use Arcantis\Kernel\App;

$email = strtolower($argv[1] ?? '');
if (!str_ends_with($email, '@arcantis.test') || !str_starts_with($email, 'e2e-')) {
    fwrite(STDERR, "Nur für E2E-Testaccounts (e2e-…@arcantis.test).\n");
    exit(1);
}
$app = new App(Config::load());
$secret = Totp::generateSecret();
$n = $app->db->run('UPDATE accounts SET totp_secret_enc = ?, totp_last_step = NULL WHERE email = ?', [$app->crypto->encrypt($secret), $email])->rowCount();
if ($n !== 1) {
    fwrite(STDERR, "Account nicht gefunden.\n");
    exit(1);
}
echo $secret;
