<?php

declare(strict_types=1);

namespace Arcantis\Http\Controller;

use Arcantis\Kernel\App;
use Arcantis\Kernel\Request;
use Arcantis\Kernel\Response;

final class AuthController
{
    public function __construct(private readonly App $app)
    {
    }

    public function csrf(Request $request): Response
    {
        $response = Response::json(['ready' => true]);
        $this->app->ensureCsrfCookie($request, $response);
        return $response;
    }

    public function register(Request $request): Response
    {
        $body = $request->json();
        $this->app->accounts->register(
            (string) ($body['email'] ?? ''),
            (string) ($body['password'] ?? ''),
            ($body['acceptTerms'] ?? false) === true,
            $request->ip,
        );
        return $this->login($request);
    }

    public function login(Request $request): Response
    {
        $body = $request->json();
        $result = $this->app->accounts->login(
            (string) ($body['email'] ?? ''),
            (string) ($body['password'] ?? ''),
            $request->ip,
            (string) ($request->header('user-agent') ?? ''),
            (string) ($body['totp'] ?? ''),
        );
        $response = Response::json(['account' => $this->app->accounts->profile($result['account_id'])]);
        $response->withCookie($this->app->sessions->cookieName, $result['token'], [
            'expires' => $result['expires'],
            'httpOnly' => true,
            'sameSite' => 'Lax',
            'secure' => $this->app->sessions->secureCookie,
        ]);
        return $response;
    }

    public function logout(Request $request): Response
    {
        /** @var array{session_id: int, account_id: int} $session */
        $session = $request->attributes['session'];
        $this->app->sessions->revoke($session['session_id']);
        return Response::json(['loggedOut' => true])->withCookie($this->app->sessions->cookieName, '', [
            'expires' => 1,
            'secure' => $this->app->sessions->secureCookie,
        ]);
    }

    public function me(Request $request): Response
    {
        /** @var array{session_id: int, account_id: int} $session */
        $session = $request->attributes['session'];
        return Response::json(['account' => $this->app->accounts->profile($session['account_id'])]);
    }
}
