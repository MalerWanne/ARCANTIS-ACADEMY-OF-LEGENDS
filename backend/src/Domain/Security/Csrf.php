<?php

declare(strict_types=1);

namespace Arcantis\Domain\Security;

use Arcantis\Kernel\HttpException;
use Arcantis\Kernel\Request;

/**
 * Double-Submit-CSRF-Schutz + Herkunftsprüfung für alle schreibenden Requests.
 * Cookie "arc_csrf" (lesbar für den eigenen Client, SameSite=Strict) muss im Header X-CSRF-Token gespiegelt werden.
 */
final class Csrf
{
    public const COOKIE = 'arc_csrf';

    /** @param list<string> $allowedOrigins */
    public function __construct(private readonly array $allowedOrigins)
    {
    }

    public function verify(Request $request): void
    {
        if (in_array($request->method, ['GET', 'HEAD', 'OPTIONS'], true)) {
            return;
        }
        $site = $request->header('sec-fetch-site');
        if ($site !== null && !in_array($site, ['same-origin', 'none'], true)) {
            throw new HttpException(403, 'csrf_origin', 'Anfrage von fremder Herkunft abgelehnt.');
        }
        $origin = $request->header('origin');
        // Fail closed: ohne konfigurierte Origins wird jede Anfrage mit Origin-Header abgelehnt.
        if ($origin !== null && !in_array($origin, $this->allowedOrigins, true)) {
            throw new HttpException(403, 'csrf_origin', 'Anfrage von fremder Herkunft abgelehnt.');
        }
        $cookie = $request->cookies[self::COOKIE] ?? '';
        $header = $request->header('x-csrf-token') ?? '';
        if ($cookie === '' || strlen($cookie) < 32 || !hash_equals($cookie, $header)) {
            throw new HttpException(403, 'csrf_invalid', 'Sicherheitstoken ungültig. Bitte lade die Seite neu.');
        }
    }
}
