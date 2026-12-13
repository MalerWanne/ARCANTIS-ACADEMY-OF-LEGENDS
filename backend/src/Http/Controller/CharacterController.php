<?php

declare(strict_types=1);

namespace Arcantis\Http\Controller;

use Arcantis\Kernel\App;
use Arcantis\Kernel\Request;
use Arcantis\Kernel\Response;

final class CharacterController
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

    public function list(Request $request): Response
    {
        $accountId = $this->accountId($request);
        return Response::json([
            'characters' => $this->app->characters->list($accountId),
            'slots' => $this->app->characters->slotLimit($accountId),
            'lastCharacterId' => $this->app->accounts->profile($accountId)['lastCharacterId'],
        ]);
    }

    public function create(Request $request): Response
    {
        $accountId = $this->accountId($request);
        $this->app->limiter->hit('char-create:' . $accountId, 10, 3600);
        $body = $request->json();
        $appearance = is_array($body['appearance'] ?? null) ? $body['appearance'] : [];
        $character = $this->app->characters->create($accountId, (string) ($body['name'] ?? ''), (string) ($body['school'] ?? ''), $appearance);
        return Response::json(['character' => $character], 201);
    }

    public function select(Request $request): Response
    {
        $this->app->characters->select($this->accountId($request), (int) $request->params['id']);
        return Response::json(['selected' => (int) $request->params['id']]);
    }

    public function delete(Request $request): Response
    {
        $body = $request->json();
        $this->app->characters->delete($this->accountId($request), (int) $request->params['id'], (string) ($body['confirmName'] ?? ''));
        return Response::json(['deleted' => (int) $request->params['id']]);
    }
}
