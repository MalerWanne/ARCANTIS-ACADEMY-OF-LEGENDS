<?php

declare(strict_types=1);

namespace Arcantis\Http\Controller;

use Arcantis\Kernel\App;
use Arcantis\Kernel\Request;
use Arcantis\Kernel\Response;

/** Öffentliche Statusinformationen – alle Werte aus echten Daten. */
final class SystemController
{
    public function __construct(private readonly App $app)
    {
    }

    public function status(Request $request): Response
    {
        // Echte Prüfung statt fester Angabe; ein Ausfall der Datenbank würde bereits vorher als 503 enden.
        $database = (int) $this->app->db->scalar('SELECT 1') === 1 ? 'ok' : 'error';
        $response = Response::json([
            'version' => (string) $this->app->settings->get('game.version'),
            'serverTime' => gmdate('Y-m-d\TH:i:s\Z', $this->app->clock->timestamp()),
            'maintenance' => $this->app->settings->bool('maintenance.enabled'),
            'maintenanceMessage' => $this->app->settings->bool('maintenance.enabled') ? (string) $this->app->settings->get('maintenance.message') : null,
            'registrationOpen' => $this->app->settings->bool('registration.open'),
            'onlineAccounts' => $this->app->sessions->onlineAccounts(),
            'database' => $database,
        ]);
        $this->app->ensureCsrfCookie($request, $response);
        return $response;
    }

    public function news(Request $request): Response
    {
        $rows = $this->app->db->all(
            'SELECT id, kind, title, body, published_at FROM announcements
              WHERE published_at IS NOT NULL AND published_at <= UTC_TIMESTAMP(3) AND (expires_at IS NULL OR expires_at > UTC_TIMESTAMP(3))
              ORDER BY published_at DESC LIMIT 10',
        );
        return Response::json(['items' => array_map(static fn (array $r): array => [
            'id' => (int) $r['id'],
            'kind' => (string) $r['kind'],
            'title' => (string) $r['title'],
            'body' => (string) $r['body'],
            'publishedAt' => (string) $r['published_at'],
        ], $rows)]);
    }
}
