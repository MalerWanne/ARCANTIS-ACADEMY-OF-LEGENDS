<?php

declare(strict_types=1);

namespace Arcantis\Http\Controller;

use Arcantis\Kernel\App;
use Arcantis\Kernel\HttpException;
use Arcantis\Kernel\Request;
use Arcantis\Kernel\Response;

/**
 * Fehlerprotokoll des Clients (Ladefehler). Datensparsam: gespeichert werden nur die Konto-ID der Sitzung,
 * Asset-Schlüssel, Fehlerart, Viewport, Grafikprofil, Build-Version und eine gekürzte Meldung – keine IP,
 * keine E-Mail, kein User-Agent. Aufbewahrung 30 Tage (cron:run).
 */
final class ClientErrorController
{
    public const KINDS = ['timeout', 'http', 'decode', 'scene'];
    /** Meldungen je Konto und Stunde. */
    public const RATE_LIMIT = 30;
    public const RETENTION_DAYS = 30;

    public function __construct(private readonly App $app)
    {
    }

    public function report(Request $request): Response
    {
        /** @var array{session_id: int, account_id: int} $session */
        $session = $request->attributes['session'];
        $accountId = $session['account_id'];
        $this->app->limiter->hit('client-errors:' . $accountId, self::RATE_LIMIT, 3600);

        $body = $request->json();
        $kind = $body['kind'] ?? null;
        if (!is_string($kind) || !in_array($kind, self::KINDS, true)) {
            throw HttpException::badRequest('validation', 'Unbekannte Fehlerart.', ['kind' => 'Erlaubt: ' . implode(', ', self::KINDS)]);
        }
        $asset = self::text($body['asset'] ?? null, 128);
        if ($asset === '') {
            throw HttpException::badRequest('validation', 'Der Asset-Schlüssel fehlt.', ['asset' => 'Pflichtfeld']);
        }
        $viewport = self::pattern($body['viewport'] ?? null, '/^\d{1,5}x\d{1,5}$/');
        $profile = self::pattern($body['profile'] ?? null, '/^[a-z_-]{1,16}$/');
        $build = self::pattern(is_string($body['build'] ?? null) ? mb_substr((string) $body['build'], 0, 32) : null, '/^[A-Za-z0-9._+-]{1,32}$/');
        $message = self::text($body['message'] ?? null, 255);

        $this->app->db->run(
            'INSERT INTO client_error_logs (account_id, kind, asset, viewport, profile, build, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [$accountId, $kind, $asset, $viewport, $profile, $build, $message, $this->app->clock->sql()],
        );
        return new Response(204);
    }

    /** Freitext: Steuerzeichen → Leerzeichen, getrimmt, auf $max Zeichen gekürzt; Nicht-Strings → '' (beim Asset dann 400). */
    private static function text(mixed $value, int $max): string
    {
        if (!is_string($value)) {
            return '';
        }
        if (!mb_check_encoding($value, 'UTF-8')) {
            $value = (string) mb_convert_encoding($value, 'UTF-8', 'UTF-8');
        }
        $clean = (string) preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $value);
        $clean = trim((string) preg_replace('/ {2,}/', ' ', $clean));
        return mb_substr($clean, 0, $max);
    }

    /** Feste Formate (Viewport, Profil, Build): passt es nicht, wird nichts gespeichert. */
    private static function pattern(mixed $value, string $regex): string
    {
        return is_string($value) && preg_match($regex, $value) === 1 ? $value : '';
    }
}
