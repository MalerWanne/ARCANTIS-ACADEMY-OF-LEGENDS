<?php

declare(strict_types=1);

namespace Arcantis\Http\Controller;

use Arcantis\Kernel\App;
use Arcantis\Kernel\Request;
use Arcantis\Kernel\Response;

/** Welt-Endpunkte. Alle laufen auf dem ausgewählten Charakter des angemeldeten Accounts. */
final class WorldController
{
    public function __construct(private readonly App $app)
    {
    }

    private function accountId(Request $request): int
    {
        /** @var array{session_id: int, account_id: int} $session */
        $session = $request->attributes['session'];
        return $session['account_id'];
    }

    private function limit(Request $request, string $bucket, int $max): int
    {
        $accountId = $this->accountId($request);
        $this->app->limiter->hit('world-' . $bucket . ':' . $accountId, $max, 60);
        return $accountId;
    }

    public function state(Request $request): Response
    {
        return Response::json($this->app->world->state($this->limit($request, 'state', 60)));
    }

    public function sync(Request $request): Response
    {
        $accountId = $this->limit($request, 'sync', 240);
        $body = $request->json();
        return Response::json($this->app->world->sync($accountId, (string) ($body['map'] ?? ''), $body['path'] ?? null, (string) ($body['dir'] ?? '')));
    }

    public function portal(Request $request): Response
    {
        $accountId = $this->limit($request, 'action', 120);
        $body = $request->json();
        return Response::json($this->app->world->usePortal(
            $accountId,
            (string) ($body['portal'] ?? ''),
            (string) ($body['map'] ?? ''),
            $body['path'] ?? null,
            (string) ($body['dir'] ?? ''),
        ));
    }

    public function talk(Request $request): Response
    {
        $accountId = $this->limit($request, 'action', 120);
        $body = $request->json();
        return Response::json($this->app->world->talk(
            $accountId,
            (string) ($body['npc'] ?? ''),
            (string) ($body['map'] ?? ''),
            $body['path'] ?? null,
            (string) ($body['dir'] ?? ''),
        ));
    }

    public function discover(Request $request): Response
    {
        $accountId = $this->limit($request, 'action', 120);
        $body = $request->json();
        $key = $body['key'] ?? null;
        return Response::json($this->app->world->discover(
            $accountId,
            is_string($key) ? $key : '',
            (string) ($body['map'] ?? ''),
            $body['path'] ?? null,
            (string) ($body['dir'] ?? ''),
        ));
    }

    public function choose(Request $request): Response
    {
        $accountId = $this->limit($request, 'action', 120);
        $body = $request->json();
        $choice = $body['choice'] ?? null;
        if (!is_int($choice)) {
            $choice = -1;
        }
        return Response::json($this->app->world->choose($accountId, (string) ($body['npc'] ?? ''), (string) ($body['node'] ?? ''), $choice));
    }

    public function prologComplete(Request $request): Response
    {
        return Response::json($this->app->world->completeProlog($this->limit($request, 'action', 120)));
    }

    public function arrivalComplete(Request $request): Response
    {
        return Response::json($this->app->world->completeArrival($this->limit($request, 'action', 120)));
    }
}
