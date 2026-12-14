<?php

declare(strict_types=1);

namespace Arcantis\Domain\Account;

use Arcantis\Domain\Security\Authorizer;
use Arcantis\Domain\Security\PasswordHasher;
use Arcantis\Domain\Security\RateLimiter;
use Arcantis\Domain\Security\SessionManager;
use Arcantis\Domain\Security\Totp;
use Arcantis\Domain\System\Audit;
use Arcantis\Domain\System\Settings;
use Arcantis\Infra\Clock;
use Arcantis\Infra\Crypto;
use Arcantis\Infra\Database;
use Arcantis\Kernel\HttpException;

final class AccountService
{
    public function __construct(
        private readonly Database $db,
        private readonly PasswordHasher $hasher,
        private readonly SessionManager $sessions,
        private readonly RateLimiter $limiter,
        private readonly Settings $settings,
        private readonly Authorizer $authorizer,
        private readonly Audit $audit,
        private readonly Crypto $crypto,
        private readonly Clock $clock,
    ) {
    }

    public static function normalizeEmail(string $email): string
    {
        return mb_strtolower(trim($email));
    }

    /** @return int neue Account-ID */
    public function register(string $email, string $password, bool $acceptedTerms, string $ip): int
    {
        if (!$this->settings->bool('registration.open')) {
            throw new HttpException(403, 'registration_closed', 'Die Registrierung ist derzeit geschlossen.');
        }
        if ($this->settings->bool('maintenance.enabled')) {
            throw new HttpException(503, 'maintenance', (string) $this->settings->get('maintenance.message'));
        }
        $this->limiter->hit('register:' . $ip, 5, 3600);
        $email = self::normalizeEmail($email);
        $errors = [];
        if (strlen($email) > 190 || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            $errors['email'] = 'Bitte gib eine gültige E-Mail-Adresse ein.';
        }
        $pwError = PasswordHasher::policyError($password);
        if ($pwError !== null) {
            $errors['password'] = $pwError;
        }
        if (!$acceptedTerms) {
            $errors['terms'] = 'Bitte bestätige die Spielregeln und den Datenschutzhinweis.';
        }
        if ($errors !== []) {
            throw HttpException::badRequest('validation', 'Bitte prüfe deine Eingaben.', $errors);
        }
        try {
            $this->db->run(
                'INSERT INTO accounts (email, password_hash, role_id, created_at, updated_at) VALUES (?, ?, 6, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))',
                [$email, $this->hasher->hash($password)],
            );
        } catch (\PDOException $e) {
            if ((int) ($e->errorInfo[1] ?? 0) === 1062) {
                // Keine Account-Enumeration: neutrale Meldung.
                throw HttpException::badRequest('validation', 'Bitte prüfe deine Eingaben.', ['email' => 'Mit dieser E-Mail-Adresse ist keine Registrierung möglich.']);
            }
            throw $e;
        }
        return $this->db->lastId();
    }

    /** @return array{account_id: int, token: string, expires: int} */
    public function login(string $email, string $password, string $ip, string $userAgent, string $totpCode = ''): array
    {
        $email = self::normalizeEmail($email);
        $ipHash = $this->sessions->ipHash($ip);
        $this->limiter->hit('login-ip:' . $ip, 20, 900);
        $this->limiter->hit('login-email:' . $email, 8, 900);

        $row = $this->db->one('SELECT id, password_hash, status, totp_secret_enc, totp_last_step FROM accounts WHERE email = ?', [$email]);
        // Konstante Arbeit auch für unbekannte Accounts (Timing-Schutz).
        $hash = $row !== null ? (string) $row['password_hash'] : '$argon2id$v=19$m=65536,t=4,p=1$c29tZXNhbHRzb21lc2FsdA$QmFzZTY0RHVtbXlIYXNoVmFsdWVGb3JUaW1pbmc';
        $valid = $this->hasher->verify($password, $hash);
        if ($row === null || !$valid) {
            $this->audit->security('login_failed', $row !== null ? (int) $row['id'] : null, $ipHash);
            throw new HttpException(401, 'invalid_credentials', 'E-Mail-Adresse oder Passwort ist falsch.');
        }
        if ($row['status'] !== 'active') {
            throw new HttpException(403, 'account_' . $row['status'], $row['status'] === 'banned'
                ? 'Dieser Account ist gesperrt. Du kannst über den Support Einspruch einlegen.'
                : 'Dieser Account ist vorübergehend gesperrt.');
        }
        $accountId = (int) $row['id'];
        if ($row['totp_secret_enc'] !== null) {
            $this->verifySecondFactor($accountId, (string) $row['totp_secret_enc'], $row['totp_last_step'] !== null ? (int) $row['totp_last_step'] : null, $totpCode, $ipHash);
        }
        if ($this->hasher->needsRehash($hash)) {
            $this->db->run('UPDATE accounts SET password_hash = ? WHERE id = ?', [$this->hasher->hash($password), $accountId]);
        }
        if ($this->settings->bool('maintenance.enabled') && !$this->authorizer->can($accountId, 'admin.access')) {
            throw new HttpException(503, 'maintenance', (string) $this->settings->get('maintenance.message'));
        }
        $session = $this->sessions->create($accountId, $userAgent, $ip);
        $this->db->run('UPDATE accounts SET last_login_at = UTC_TIMESTAMP(3) WHERE id = ?', [$accountId]);
        return ['account_id' => $accountId] + $session;
    }

    /**
     * Zweiter Faktor (TOTP, RFC 6238). Ein Code gilt nur einmal: der zuletzt verwendete Zeitschritt
     * wird gespeichert, ältere oder gleiche Schritte werden abgelehnt (Replay-Schutz).
     */
    private function verifySecondFactor(int $accountId, string $secretEnc, ?int $lastStep, string $code, string $ipHash): void
    {
        $code = preg_replace('/\s+/', '', $code) ?? '';
        if ($code === '') {
            throw new HttpException(401, 'totp_required', 'Bitte gib den Code aus deiner Authenticator-App ein.');
        }
        $secret = $this->crypto->decrypt($secretEnc);
        if ($secret === null) {
            // Schlüssel passt nicht zum gespeicherten Geheimnis: nicht stillschweigend durchlassen.
            throw new HttpException(500, 'totp_unavailable', 'Die Zwei-Faktor-Prüfung ist derzeit nicht möglich. Bitte wende dich an den Betreiber.');
        }
        $step = Totp::matchStep($secret, $code, $this->clock->timestamp());
        if ($step === null || ($lastStep !== null && $step <= $lastStep)) {
            $this->audit->security('totp_failed', $accountId, $ipHash);
            throw new HttpException(401, 'totp_invalid', 'Der Code ist ungültig oder wurde bereits verwendet.');
        }
        // Bedingtes Update schließt den Wettlauf zweier gleichzeitiger Anmeldungen mit demselben Code.
        $claimed = $this->db->run(
            'UPDATE accounts SET totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)',
            [$step, $accountId, $step],
        )->rowCount();
        if ($claimed !== 1) {
            $this->audit->security('totp_failed', $accountId, $ipHash);
            throw new HttpException(401, 'totp_invalid', 'Der Code ist ungültig oder wurde bereits verwendet.');
        }
    }

    /** @return array<string, mixed> öffentlich sichere Accountdaten für den eigenen Client */
    public function profile(int $accountId): array
    {
        $row = $this->db->one(
            'SELECT a.id, a.email, a.role_id, a.chat_safety, a.premium_until, a.last_character_id, a.totp_secret_enc IS NOT NULL AS has_2fa,
                    r.role_key, r.name AS rank_name, r.color_primary, r.color_secondary, r.symbol
               FROM accounts a JOIN roles r ON r.id = a.role_id WHERE a.id = ?',
            [$accountId],
        );
        if ($row === null) {
            throw HttpException::unauthorized();
        }
        $perms = array_keys($this->authorizer->permissionsOf($accountId));
        sort($perms);
        return [
            'id' => (int) $row['id'],
            'email' => (string) $row['email'],
            'rank' => [
                'key' => $row['role_key'],
                'name' => $row['rank_name'],
                'primary' => $row['color_primary'],
                'secondary' => $row['color_secondary'],
                'symbol' => $row['symbol'],
            ],
            'chatSafety' => $row['chat_safety'],
            'premiumUntil' => $row['premium_until'],
            'lastCharacterId' => $row['last_character_id'] !== null ? (int) $row['last_character_id'] : null,
            'has2fa' => (bool) $row['has_2fa'],
            'permissions' => $perms,
        ];
    }
}
