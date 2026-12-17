<?php

declare(strict_types=1);

namespace Arcantis\Cli;

use Arcantis\Domain\Account\AccountService;
use Arcantis\Domain\Account\OperatorGuard;
use Arcantis\Domain\Combat\CombatRecovery;
use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\Combat\IdempotencyStore;
use Arcantis\Domain\Combat\Sim\Simulator;
use Arcantis\Domain\Security\Authorizer;
use Arcantis\Domain\Security\PasswordHasher;
use Arcantis\Domain\Security\Totp;
use Arcantis\Domain\System\Audit;
use Arcantis\Domain\System\Seeder;
use Arcantis\Domain\System\Settings;
use Arcantis\Domain\World\ContentRepository;
use Arcantis\Http\Controller\ClientErrorController;
use Arcantis\Infra\Clock;
use Arcantis\Infra\Config;
use Arcantis\Infra\Crypto;
use Arcantis\Infra\Database;
use Arcantis\Infra\Logger;
use Arcantis\Infra\Migrator;

final class Console
{
    private const REQUIRED_EXTENSIONS = ['pdo', 'pdo_mysql', 'mbstring', 'json', 'sodium', 'intl'];

    /**
     * @param Database|null $database Nur für Tests: feste Verbindung statt config/config.php
     * @param resource|null $out Nur für Tests: Ausgabestrom statt STDOUT
     * @param Crypto|null $crypto Nur für Tests: Schlüssel statt app.key aus config/config.php (Kampf-Seeds entschlüsseln)
     * @param Clock|null $clock Nur für Tests: feste Uhr
     */
    public function __construct(
        private readonly ?Database $database = null,
        private readonly mixed $out = null,
        private readonly ?Crypto $crypto = null,
        private readonly ?Clock $clock = null,
    ) {
    }

    /** @param list<string> $args */
    public function run(array $args): int
    {
        $command = $args[0] ?? 'help';
        try {
            return match ($command) {
                'install' => $this->install(),
                'doctor' => $this->doctor(),
                'migrate' => $this->migrate(),
                'migrate:rollback' => $this->rollback(),
                'seed' => $this->seed(),
                'cron:run' => $this->cron(),
                'maintenance' => $this->maintenance($args[1] ?? ''),
                'ratelimit:clear' => $this->rateLimitClear(),
                'news:add' => $this->newsAdd($args[1] ?? '', $args[2] ?? '', $args[3] ?? 'news'),
                'combat:release' => $this->combatRelease($args[1] ?? ''),
                'sim:combat' => $this->simCombat(array_slice($args, 1)),
                default => $this->help(),
            };
        } catch (\Throwable $e) {
            $this->line('FEHLER: ' . $e->getMessage());
            return 1;
        }
    }

    private function help(): int
    {
        $this->line(<<<TXT
        ARCANTIS – Kommandozeile
          install                 Erstinstallation (prüft Voraussetzungen, erzeugt config, migriert, legt Betreiber an)
          doctor                  Prüft PHP, Extensions, Limits, Datenbank
          migrate                 Ausstehende Migrationen ausführen
          migrate:rollback        Letzte Migration zurückrollen (vorher Backup!)
          seed                    Stammdaten (Ränge, Berechtigungen, Einstellungen) idempotent einspielen
          cron:run                Wartung (für Cronjob: * * * * *)
          maintenance on|off      Wartungsmodus schalten
          ratelimit:clear         Alle aktiven Ratenbegrenzungen aufheben (z. B. nach Fehlalarm bei geteilter IP)
          news:add TITEL TEXT [news|event|maintenance|patch]   Neuigkeit veröffentlichen
          combat:release CHARAKTER-ID   Hängenden Kampf technisch abbrechen (Rückkehrposition, keine Belohnung, Audit)
          sim:combat [--school=<key>|all] [--enemy=<key>|all] [--runs=N] [--seed=S] [--csv=<pfad>] [--mirror]
                                  Kampfsimulation ohne Datenbank (Schule × Gegner, Boss, Tutorial; Balancing)
        TXT);
        return 0;
    }

    private function line(string $s): void
    {
        fwrite(is_resource($this->out) ? $this->out : STDOUT, $s . PHP_EOL);
    }

    private function ask(string $label, string $env, ?string $default = null, bool $secret = false): string
    {
        $fromEnv = getenv($env);
        if ($fromEnv !== false && $fromEnv !== '') {
            return $fromEnv;
        }
        $prompt = $label . ($default !== null && !$secret ? " [{$default}]" : '') . ': ';
        fwrite(STDOUT, $prompt);
        if ($secret && stream_isatty(STDIN)) {
            shell_exec('stty -echo');
        }
        $value = trim((string) fgets(STDIN));
        if ($secret && stream_isatty(STDIN)) {
            shell_exec('stty echo');
            fwrite(STDOUT, PHP_EOL);
        }
        return $value === '' && $default !== null ? $default : $value;
    }

    private function db(): Database
    {
        if ($this->database !== null) {
            return $this->database;
        }
        $c = Config::load();
        return Database::connect([
            'host' => $c->string('db.host', 'localhost'),
            'port' => (int) $c->get('db.port', 3306),
            'name' => $c->string('db.name'),
            'user' => $c->string('db.user'),
            'password' => $c->string('db.password'),
        ]);
    }

    /** Kampf-Recovery mit dem Anwendungsschlüssel (app.key) und dem Anwendungslog. */
    private function recovery(Database $db): CombatRecovery
    {
        $crypto = $this->crypto ?? Crypto::fromBase64(Config::load()->string('app.key'));
        return new CombatRecovery($db, $this->clock ?? new Clock(), $crypto, new ContentRepository(), new Logger(ARCANTIS_ROOT . '/storage/logs'));
    }

    private function migrator(Database $db): Migrator
    {
        return new Migrator($db, ARCANTIS_ROOT . '/database/migrations');
    }

    /** @return list<string> Probleme */
    private function requirements(): array
    {
        $problems = [];
        if (PHP_VERSION_ID < 80200) {
            $problems[] = 'PHP 8.2 oder neuer erforderlich (gefunden: ' . PHP_VERSION . ').';
        }
        foreach (self::REQUIRED_EXTENSIONS as $ext) {
            if (!extension_loaded($ext)) {
                $problems[] = "PHP-Erweiterung fehlt: {$ext}";
            }
        }
        foreach (['storage/logs', 'storage/cache', 'storage/uploads', 'storage/backups', 'config'] as $dir) {
            $path = ARCANTIS_ROOT . '/' . $dir;
            if (!is_dir($path) && !@mkdir($path, 0750, true)) {
                $problems[] = "Verzeichnis nicht anlegbar: {$dir}";
            } elseif (!is_writable($path)) {
                $problems[] = "Verzeichnis nicht beschreibbar: {$dir}";
            }
        }
        return $problems;
    }

    private function doctor(): int
    {
        $this->line('PHP ' . PHP_VERSION . ' (' . PHP_SAPI . ')');
        foreach (['memory_limit', 'max_execution_time', 'post_max_size', 'upload_max_filesize', 'opcache.enable'] as $ini) {
            $this->line(sprintf('  %-22s %s', $ini, (string) ini_get($ini)));
        }
        $this->line('  APCu                   ' . (function_exists('apcu_fetch') && (bool) ini_get('apc.enabled') ? 'verfügbar' : 'nicht verfügbar (derzeit nicht benötigt)'));
        $this->line('  Argon2id               ' . (defined('PASSWORD_ARGON2ID') ? 'verfügbar' : 'nicht verfügbar (bcrypt)'));
        $problems = $this->requirements();
        try {
            $db = $this->db();
            $this->line('  Datenbank              ' . (string) $db->scalar('SELECT VERSION()'));
            $pending = array_diff($this->migrator($db)->available(), $this->migrator($db)->applied());
            $this->line('  Ausstehende Migrationen ' . count($pending));
        } catch (\Throwable $e) {
            $problems[] = 'Datenbank: ' . $e->getMessage();
        }
        foreach ($problems as $p) {
            $this->line('  ✗ ' . $p);
        }
        $this->line($problems === [] ? 'Alles in Ordnung.' : count($problems) . ' Problem(e) gefunden.');
        return $problems === [] ? 0 : 1;
    }

    private function install(): int
    {
        $configFile = getenv('ARCANTIS_CONFIG') ?: ARCANTIS_ROOT . '/config/config.php';
        $lock = ARCANTIS_ROOT . '/storage/installed.lock';
        if (is_file($lock)) {
            $this->line('ARCANTIS ist bereits installiert (storage/installed.lock). Abbruch.');
            return 1;
        }
        $this->line('== ARCANTIS Installation ==');
        $problems = $this->requirements();
        if ($problems !== []) {
            foreach ($problems as $p) {
                $this->line('  ✗ ' . $p);
            }
            return 1;
        }
        $this->line('  ✓ PHP ' . PHP_VERSION . ' und Erweiterungen');

        $url = rtrim($this->ask('Öffentliche URL (z. B. https://arcantis.example)', 'ARCANTIS_INSTALL_URL'), '/');
        $dbHost = $this->ask('Datenbank-Host', 'ARCANTIS_INSTALL_DB_HOST', 'localhost');
        $dbPort = (int) $this->ask('Datenbank-Port', 'ARCANTIS_INSTALL_DB_PORT', '3306');
        $dbName = $this->ask('Datenbank-Name', 'ARCANTIS_INSTALL_DB_NAME');
        $dbUser = $this->ask('Datenbank-Benutzer', 'ARCANTIS_INSTALL_DB_USER');
        $dbPass = $this->ask('Datenbank-Passwort', 'ARCANTIS_INSTALL_DB_PASSWORD', null, true);
        $secure = str_starts_with($url, 'https://');

        if (is_file($configFile)) {
            throw new \RuntimeException('config/config.php existiert bereits. Bitte prüfen und ggf. manuell entfernen.');
        }
        $db = Database::connect(['host' => $dbHost, 'port' => $dbPort, 'name' => $dbName, 'user' => $dbUser, 'password' => $dbPass]);
        $this->line('  ✓ Datenbankverbindung: ' . (string) $db->scalar('SELECT VERSION()'));

        $email = AccountService::normalizeEmail($this->ask('E-Mail des Betreiberaccounts', 'ARCANTIS_INSTALL_ADMIN_EMAIL'));
        if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            throw new \RuntimeException('Ungültige E-Mail-Adresse.');
        }
        $password = $this->ask('Passwort des Betreiberaccounts (min. 10 Zeichen, kein Standardpasswort)', 'ARCANTIS_INSTALL_ADMIN_PASSWORD', null, true);
        $pwError = PasswordHasher::policyError($password);
        if ($pwError !== null) {
            throw new \RuntimeException($pwError);
        }

        $key = base64_encode(random_bytes(32));
        $config = [
            'app' => ['env' => 'production', 'key' => $key, 'url' => $url, 'allowed_origins' => [$url]],
            'db' => ['host' => $dbHost, 'port' => $dbPort, 'name' => $dbName, 'user' => $dbUser, 'password' => $dbPass],
            'session' => ['secure' => $secure],
            'mail' => ['smtp_host' => '', 'smtp_port' => 587, 'smtp_user' => '', 'smtp_password' => '', 'from' => ''],
            'discord' => ['webhooks' => []],
        ];
        // Konfiguration zuerst in eine Temp-Datei mit Rechten 0600 schreiben (kein Fenster mit Standardrechten)
        // und erst nach erfolgreicher Installation an ihren Platz verschieben. Scheitert ein Schritt,
        // bleibt keine halbe config.php zurück, die einen neuen Versuch blockiert.
        $tmpConfig = $configFile . '.installing';
        $oldUmask = umask(0077);
        $written = file_put_contents($tmpConfig, "<?php\n\n// Erzeugt durch den ARCANTIS-Installer am " . gmdate('Y-m-d H:i') . " UTC. Nicht einchecken.\nreturn " . var_export($config, true) . ";\n");
        umask($oldUmask);
        if ($written === false) {
            throw new \RuntimeException('Konfiguration konnte nicht geschrieben werden (Schreibrechte für config/ prüfen).');
        }
        chmod($tmpConfig, 0600);
        try {

        $applied = $this->migrator($db)->migrate();
        $this->line('  ✓ Migrationen: ' . (count($applied) > 0 ? implode(', ', $applied) : 'keine ausstehend'));
        (new Seeder($db))->run();
        $this->line('  ✓ Stammdaten (6 Ränge, Berechtigungen, Einstellungen)');

        $crypto = new Crypto((string) base64_decode($key, true));
        $hasher = new PasswordHasher();
        $existing = $db->scalar('SELECT id FROM accounts WHERE email = ?', [$email]);
        if ($existing !== null) {
            throw new \RuntimeException('Für diese E-Mail existiert bereits ein Account.');
        }
        $db->run('INSERT INTO accounts (email, password_hash, role_id, created_at, updated_at) VALUES (?, ?, 6, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))', [$email, $hasher->hash($password)]);
        $accountId = $db->lastId();
        $authorizer = new Authorizer($db);
        (new OperatorGuard($db, $authorizer, new Audit($db)))->createFirstOperator($accountId);
        $secret = Totp::generateSecret();
        $db->run('UPDATE accounts SET totp_secret_enc = ? WHERE id = ?', [$crypto->encrypt($secret), $accountId]);
        $this->line('  ✓ Betreiberaccount angelegt (öffentlicher Rang: Game Master)');
        $this->line('');
        $this->line('  Zwei-Faktor-Authentifizierung (Pflicht für das Control Center):');
        $this->line('  Geheimnis: ' . $secret);
        $this->line('  URI:       ' . Totp::uri($secret, $email));
        $this->line('  Bitte jetzt in einer Authenticator-App hinterlegen. Das Geheimnis wird nicht erneut angezeigt.');
        } catch (\Throwable $e) {
            @unlink($tmpConfig);
            throw $e;
        }
        if (!rename($tmpConfig, $configFile)) {
            throw new \RuntimeException('Konfiguration konnte nicht aktiviert werden: ' . $tmpConfig . ' manuell nach config.php verschieben.');
        }
        $this->line('  ✓ Konfiguration geschrieben (Rechte 0600)');

        file_put_contents($lock, gmdate('c') . "\n");
        (new Logger(ARCANTIS_ROOT . '/storage/logs'))->info('installed', ['account' => $accountId]);
        $this->line('');
        $this->line('Installation abgeschlossen. Der Installer ist nun gesperrt (storage/installed.lock).');
        return 0;
    }

    private function migrate(): int
    {
        $applied = $this->migrator($this->db())->migrate();
        $this->line($applied === [] ? 'Keine ausstehenden Migrationen.' : 'Angewendet: ' . implode(', ', $applied));
        return 0;
    }

    private function rollback(): int
    {
        $v = $this->migrator($this->db())->rollback();
        $this->line($v === null ? 'Nichts zurückzurollen.' : 'Zurückgerollt: ' . $v);
        return 0;
    }

    private function seed(): int
    {
        (new Seeder($this->db()))->run();
        $this->line('Stammdaten eingespielt.');
        return 0;
    }

    private function cron(): int
    {
        $db = $this->db();
        $sessions = $db->run('DELETE FROM account_sessions WHERE expires_at < UTC_TIMESTAMP(3) OR revoked_at < (UTC_TIMESTAMP(3) - INTERVAL 7 DAY)')->rowCount();
        $limits = $db->run('DELETE FROM rate_limits WHERE window_start < ?', [time() - 86400])->rowCount();
        $idem = $db->run('DELETE FROM idempotency_keys WHERE created_at < (UTC_TIMESTAMP(3) - INTERVAL 1 DAY)')->rowCount();
        $combatIdem = IdempotencyStore::purgeExpired($db);
        // Fehlerprotokoll des Clients: 30 Tage Aufbewahrung.
        $clientErrors = $db->run('DELETE FROM client_error_logs WHERE created_at < (UTC_TIMESTAMP(3) - INTERVAL ? DAY)', [ClientErrorController::RETENTION_DAYS])->rowCount();
        $logs = (new Logger(ARCANTIS_ROOT . '/storage/logs'))->prune(14);
        // Kämpfe (Spec 14.5): höchstens 50 je Lauf, je Kampf eine eigene kurze Transaktion, nie Belohnungen.
        $combat = $this->recovery($db)->sweep(CombatRecovery::SWEEP_LIMIT);
        $this->line(sprintf('cron: sessions=%d rate_limits=%d idempotency=%d combat_idempotency=%d client_errors=%d logs=%d', $sessions, $limits, $idem, $combatIdem, $clientErrors, $logs));
        $this->line(sprintf('cron: combat caught_up=%d paused=%d aborted=%d released=%d', $combat['caughtUp'], $combat['paused'], $combat['aborted'], $combat['released']));
        return 0;
    }

    private function rateLimitClear(): int
    {
        $db = $this->db();
        $n = $db->run('DELETE FROM rate_limits')->rowCount();
        (new Audit($db))->record(null, 'system.ratelimit_clear', null, null, 'CLI', ['buckets' => $n]);
        $this->line('Ratenbegrenzungen aufgehoben: ' . $n);
        return 0;
    }

    private function maintenance(string $mode): int
    {
        if (!in_array($mode, ['on', 'off'], true)) {
            $this->line('Verwendung: maintenance on|off');
            return 1;
        }
        $db = $this->db();
        (new Settings($db))->set('maintenance.enabled', $mode === 'on');
        (new Audit($db))->record(null, 'system.maintenance', null, null, 'CLI', ['enabled' => $mode === 'on']);
        $this->line('Wartungsmodus: ' . $mode);
        return 0;
    }

    private function newsAdd(string $title, string $body, string $kind): int
    {
        if (mb_strlen($title) < 3 || mb_strlen($title) > 120 || $body === '' || !in_array($kind, ['news', 'event', 'maintenance', 'patch'], true)) {
            $this->line('Verwendung: news:add "Titel" "Text" [news|event|maintenance|patch]');
            return 1;
        }
        $db = $this->db();
        $db->run('INSERT INTO announcements (kind, title, body, published_at, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))', [$kind, $title, $body]);
        (new Audit($db))->record(null, 'announcement.publish', 'announcement', (string) $db->lastId(), 'CLI');
        $this->line('Neuigkeit veröffentlicht.');
        return 0;
    }

    /**
     * Technischer Abbruch eines hängenden Kampfes durch den Betreiber (CombatRecovery::release): laufende Sitzung
     * aborted mit Ereignis result {reason: operator_release}, Kampfzeile auf idle, Figur an die Rückkehrposition, keine
     * Belohnung, keine Abklingzeit, keine Anti-Cheat-Meldung; Audit-Eintrag combat.release in derselben Transaktion.
     */
    private function combatRelease(string $arg): int
    {
        if (preg_match('/^[1-9][0-9]{0,9}$/', $arg) !== 1) {
            $this->line('Verwendung: combat:release CHARAKTER-ID');
            return 1;
        }
        $characterId = (int) $arg;
        $db = $this->db();
        if ($db->scalar('SELECT 1 FROM characters WHERE id = ?', [$characterId]) === null) {
            $this->line('Unbekannter Charakter: ' . $characterId);
            return 1;
        }
        $recovery = $this->recovery($db);
        $released = $db->transaction(function () use ($db, $recovery, $characterId): ?array {
            $done = $recovery->release($characterId);
            if ($done !== null) {
                (new Audit($db))->record(null, 'combat.release', 'character', (string) $characterId, 'CLI',
                    ['combatRef' => $done['combatRef'], 'sessionAborted' => $done['sessionAborted'], 'return' => $done['return']]);
            }
            return $done;
        });
        if ($released === null) {
            $this->line('Charakter ' . $characterId . ' ist nicht im Kampf.');
            return 1;
        }
        $back = $released['return'];
        $this->line(sprintf('Kampf abgebrochen: Charakter %d zurück auf %s (%.3f/%.3f), keine Belohnung.', $characterId, $back['map'], $back['x'], $back['y']));
        return 0;
    }

    /**
     * `sim:combat` (Spec 9.7, BALANCING.md „Simulation M3“): reine Engine ohne Datenbank, feste Seeds
     * (Simulator::seedHex). Gegner „all“ = alle Standardgegner, der Boss und das Kampftutorial („tutorial“).
     * Beim Boss zusätzlich: Anteil der Kämpfe, die Phase 3 erreichen, und mit mindestens einem „Urteil der Ewigkeit“.
     * `--mirror` gibt danach den Spiegel Schule gegen Schule aus (informativ, keine Zielwerte).
     *
     * @param list<string> $args
     */
    private function simCombat(array $args): int
    {
        $opt = ['school' => 'all', 'enemy' => 'all', 'runs' => '200', 'seed' => '1', 'csv' => ''];
        $mirror = false;
        foreach ($args as $arg) {
            if ($arg === '--mirror') {
                $mirror = true;
                continue;
            }
            if (preg_match('/^--(school|enemy|runs|seed|csv)=(.*)$/', $arg, $m) !== 1) {
                $this->line('Unbekannte Option: ' . $arg);
                return 1;
            }
            $opt[$m[1]] = $m[2];
        }
        if (preg_match('/^[1-9][0-9]{0,5}$/', $opt['runs']) !== 1 || preg_match('/^[0-9]{1,9}$/', $opt['seed']) !== 1) {
            $this->line('--runs muss 1–999999 sein, --seed eine nicht negative Zahl');
            return 1;
        }
        $sim = new Simulator(CombatContent::load(ARCANTIS_ROOT . '/content', ARCANTIS_ROOT . '/shared/data'));
        $allEnemies = [...$sim->enemies(), Simulator::TUTORIAL];
        $schools = $opt['school'] === 'all' ? $sim->schools() : [$opt['school']];
        $enemies = $opt['enemy'] === 'all' ? $allEnemies : [$opt['enemy']];
        foreach ($schools as $school) {
            if (!in_array($school, $sim->schools(), true)) {
                $this->line('Unbekannte Schule: ' . $school);
                return 1;
            }
        }
        foreach ($enemies as $enemy) {
            if (!in_array($enemy, $allEnemies, true)) {
                $this->line('Unbekannter Gegner: ' . $enemy . ' (erlaubt: ' . implode(', ', $allEnemies) . ')');
                return 1;
            }
        }
        $runs = (int) $opt['runs'];
        $seed = (int) $opt['seed'];
        $this->line(sprintf('%-20s %-10s %5s %9s %8s %10s %12s %14s %8s %13s', 'Gegner', 'Schule', 'Stufe', 'Siegquote', 'Ø Runden', 'Ø Rest-LP', 'Reaktionen', 'Karteneinsatz', 'Phase 3', 'Urteil (Ø)'));
        $rows = [['enemy', 'school', 'level', 'runs', 'wins', 'defeats', 'stalled', 'win_rate', 'avg_rounds', 'avg_hp_left_pct', 'reactions_per_fight', 'reaction_fight_pct', 'cast_rate',
            'phase3_pct', 'judgement_fight_pct', 'judgements_per_fight']];
        foreach ($enemies as $enemy) {
            $boss = $sim->isBoss($enemy);
            foreach ($schools as $school) {
                $r = $sim->pairing($school, $enemy, $runs, $seed);
                $this->line(sprintf('%-20s %-10s %5d %8.1f%% %8.2f %9.1f%% %5.2f (%3.0f%%) %13.1f%% %8s %13s', $enemy, $school, $r['level'], $r['winRate'], $r['avgRounds'], $r['avgHpLeftPct'], $r['reactionsPerFight'], $r['reactionFightPct'], $r['castRate'],
                    $boss ? sprintf('%.1f%%', $r['phase3Pct']) : '–', $boss ? sprintf('%.1f%% (%.2f)', $r['judgementFightPct'], $r['judgementsPerFight']) : '–'));
                $rows[] = [$enemy, $school, (string) $r['level'], (string) $runs, (string) $r['wins'], (string) $r['defeats'], (string) $r['stalled'],
                    sprintf('%.1f', $r['winRate']), sprintf('%.2f', $r['avgRounds']), sprintf('%.1f', $r['avgHpLeftPct']),
                    sprintf('%.2f', $r['reactionsPerFight']), sprintf('%.1f', $r['reactionFightPct']), sprintf('%.1f', $r['castRate']),
                    sprintf('%.1f', $r['phase3Pct']), sprintf('%.1f', $r['judgementFightPct']), sprintf('%.2f', $r['judgementsPerFight'])];
            }
        }
        if ($mirror) {
            // Spiegel Schule gegen Schule (Stufe 3, gleiche Initiative): nur informativ, Spec 9.7 – PvP-Grenzen erst ab M9
            $this->line('Spiegel Schule gegen Schule (Siegquote Slot 0, informativ):');
            foreach ($schools as $school) {
                $this->line(sprintf('  %-10s %5.1f%%', $school, $sim->duel($school, $school, $runs, $seed)));
            }
        }
        if ($opt['csv'] !== '') {
            $fh = fopen($opt['csv'], 'w');
            if ($fh === false) {
                $this->line('CSV-Datei nicht schreibbar: ' . $opt['csv']);
                return 1;
            }
            foreach ($rows as $row) {
                fputcsv($fh, $row, ',', '"', '');
            }
            fclose($fh);
            $this->line('CSV geschrieben: ' . $opt['csv']);
        }
        return 0;
    }
}
