<?php

declare(strict_types=1);

namespace Arcantis\Kernel;

/**
 * Minimaler Router: Methode + Pfadmuster mit {param}-Platzhaltern.
 * Jede Route deklariert explizit, ob sie Anmeldung erfordert.
 */
final class Router
{
    /** @var list<array{method: string, regex: string, names: list<string>, handler: callable, auth: bool}> */
    private array $routes = [];

    public function add(string $method, string $pattern, callable $handler, bool $auth = false): void
    {
        $names = [];
        $regex = preg_replace_callback('/\{([a-z][a-zA-Z0-9]*)\}/', static function (array $m) use (&$names): string {
            $names[] = $m[1];
            return '([0-9]+)';
        }, $pattern);
        $this->routes[] = ['method' => $method, 'regex' => '#^' . $regex . '$#', 'names' => $names, 'handler' => $handler, 'auth' => $auth];
    }

    /** @return list<string> Pfadmuster aller Routen (für Tests und Dokumentation). */
    public function patterns(): array
    {
        return array_map(static fn (array $r): string => $r['method'] . ' ' . $r['regex'], $this->routes);
    }

    /** @return array{handler: callable, auth: bool, params: array<string, string>} */
    public function match(string $method, string $path): array
    {
        $allowed = false;
        foreach ($this->routes as $route) {
            if (preg_match($route['regex'], $path, $m) !== 1) {
                continue;
            }
            if ($route['method'] !== $method) {
                $allowed = true;
                continue;
            }
            $params = [];
            foreach ($route['names'] as $i => $name) {
                $params[$name] = $m[$i + 1];
            }
            return ['handler' => $route['handler'], 'auth' => $route['auth'], 'params' => $params];
        }
        if ($allowed) {
            throw new HttpException(405, 'method_not_allowed', 'Diese Methode ist hier nicht erlaubt.');
        }
        throw HttpException::notFound('Diese Schnittstelle existiert nicht.');
    }
}
