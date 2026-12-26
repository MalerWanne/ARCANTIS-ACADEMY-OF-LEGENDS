<?php

declare(strict_types=1);

namespace Arcantis\Http\Controller;

use Arcantis\Domain\Combat\CombatService;
use Arcantis\Domain\Combat\IdempotencyStore;
use Arcantis\Kernel\App;
use Arcantis\Kernel\HttpException;
use Arcantis\Kernel\Request;
use Arcantis\Kernel\Response;

/**
 * Kampf-Endpunkte `/api/v1/combat/*` (M3-B Task 9). Dünn: Ratenbegrenzung → Idempotency-Key → Eingabevalidierung →
 * CombatService → Abbildung von {status, body} auf den üblichen Umschlag.
 *
 * Abgelehnte Kampfaufrufe liefert der Dienst als {status, body: {error{code, message}, state}} zurück (nicht geworfen,
 * damit nachgeholte Runden und Anti-Cheat-Meldungen committen); hier werden sie zu
 * `{ok: false, error: {code, message, details: {state}}}` – derselbe Fehlerumschlag wie bei geworfenen HttpExceptions,
 * der aktuelle Kampfzustand steht in `error.details.state`.
 *
 * Der Client sendet nur Referenz, Runde, Version, Aktion, Karteninstanz und Zielslot – Kosten, Werte und Zufall
 * kommen ausschließlich vom Server. Der Kopf `X-Arcantis-Test-Seed` wird nur im Test-/Entwicklungsbetrieb
 * (CombatService::testSeedAllowed) weitergereicht, sonst ignoriert.
 */
final class CombatController
{
    public const WRITE_LIMIT = 180;
    public const READ_LIMIT = 240;
    private const WINDOW = 60;
    private const UUID = '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/';
    private const CARD = '/^c-\d{1,4}$/';
    private const ACTIONS = ['cast', 'pass', 'flee'];
    private const MAX_SLOT = 7;
    private const SPAWN_KEY_MAX = 64;

    private readonly bool $testSeedAllowed;

    public function __construct(private readonly App $app)
    {
        $this->testSeedAllowed = CombatService::testSeedAllowed($app->config);
    }

    public function start(Request $request): Response
    {
        [$accountId, $key] = $this->write($request);
        $body = $request->json();
        $spawnKey = $body['spawnKey'] ?? null;
        if (!is_string($spawnKey) || $spawnKey === '' || mb_strlen($spawnKey) > self::SPAWN_KEY_MAX) {
            throw self::invalid('spawnKey', 'Bitte gib einen gültigen Gegner an.');
        }
        return self::respond($this->app->combat()->start($accountId, $spawnKey, $key, $this->testSeed($request)));
    }

    public function tutorialStart(Request $request): Response
    {
        [$accountId, $key] = $this->write($request);
        $request->json();
        return self::respond($this->app->combat()->startTutorial($accountId, $key, $this->testSeed($request)));
    }

    public function tutorialSkip(Request $request): Response
    {
        [$accountId, $key] = $this->write($request);
        $request->json();
        return self::respond($this->app->combat()->skipTutorial($accountId, $key));
    }

    public function resume(Request $request): Response
    {
        [$accountId, $key] = $this->write($request);
        $body = $request->json();
        return self::respond($this->app->combat()->resume($accountId, self::combatRef($body), $key));
    }

    public function exchange(Request $request): Response
    {
        [$accountId, $key] = $this->write($request);
        $body = $request->json();
        $ref = self::combatRef($body);
        $round = self::counter($body, 'round');
        $version = self::counter($body, 'expectedVersion');
        $card = self::card($body['cardInstance'] ?? null) ?? throw self::invalid('cardInstance', 'Bitte wähle eine Karte.');
        return self::respond($this->app->combat()->exchange($accountId, $ref, $round, $version, $card, $key));
    }

    public function action(Request $request): Response
    {
        [$accountId, $key] = $this->write($request);
        $body = $request->json();
        $ref = self::combatRef($body);
        $round = self::counter($body, 'round');
        $version = self::counter($body, 'expectedVersion');
        $kind = $body['action'] ?? null;
        if (!is_string($kind) || !in_array($kind, self::ACTIONS, true)) {
            throw self::invalid('action', 'Diese Aktion gibt es nicht.');
        }
        $action = ['action' => $kind];
        if (array_key_exists('cardInstance', $body) && $body['cardInstance'] !== null) {
            $action['cardInstance'] = self::card($body['cardInstance']) ?? throw self::invalid('cardInstance', 'Diese Karte gibt es nicht.');
        }
        if (array_key_exists('targetSlot', $body) && $body['targetSlot'] !== null) {
            $slot = $body['targetSlot'];
            if (!is_int($slot) || $slot < 0 || $slot > self::MAX_SLOT) {
                throw self::invalid('targetSlot', 'Dieses Ziel gibt es nicht.');
            }
            $action['targetSlot'] = $slot;
        }
        if ($kind === 'cast' && !isset($action['cardInstance'])) {
            throw self::invalid('cardInstance', 'Bitte wähle eine Karte.');
        }
        return self::respond($this->app->combat()->action($accountId, $ref, $round, $version, $action, $key));
    }

    public function flee(Request $request): Response
    {
        [$accountId, $key] = $this->write($request);
        $body = $request->json();
        $ref = self::combatRef($body);
        $version = self::counter($body, 'expectedVersion');
        return self::respond($this->app->combat()->flee($accountId, $ref, $version, $key));
    }

    /**
     * Notausgang (Entscheidung E2): nur für den eigenen, vom Server als nicht ladbar/nicht fortsetzbar erkannten Kampf.
     * Ratenklasse `combat` (wie alle schreibenden Kampfaufrufe), Idempotency-Key Pflicht, CSRF über den Router.
     */
    public function abandon(Request $request): Response
    {
        [$accountId, $key] = $this->write($request);
        $body = $request->json();
        return self::respond($this->app->combat()->abandon($accountId, self::combatRef($body), $key));
    }

    public function state(Request $request): Response
    {
        $accountId = $this->accountId($request);
        $this->app->limiter->hit('combat-read:' . $accountId, self::READ_LIMIT, self::WINDOW);
        $since = $request->query['since'] ?? '0';
        if (!is_string($since) || preg_match('/^\d{1,9}$/', $since) !== 1) {
            throw self::invalid('since', 'Ungültige Ereignisnummer.');
        }
        return Response::json($this->app->combat()->state($accountId, (int) $since));
    }

    // ---------------------------------------------------------------------------------------------

    private function accountId(Request $request): int
    {
        /** @var array{session_id: int, account_id: int} $session */
        $session = $request->attributes['session'];
        return $session['account_id'];
    }

    /**
     * Gemeinsamer Vorspann schreibender Endpunkte: Ratenbegrenzung je Account, dann Idempotency-Key (UUID v4).
     * @return array{0: int, 1: string}
     */
    private function write(Request $request): array
    {
        $accountId = $this->accountId($request);
        $this->app->limiter->hit('combat:' . $accountId, self::WRITE_LIMIT, self::WINDOW);
        $key = $request->header('Idempotency-Key');
        if ($key === null || !IdempotencyStore::isValidKey($key)) {
            throw HttpException::badRequest('invalid_idempotency_key', 'Der Idempotenz-Schlüssel muss eine UUID (v4) sein.');
        }
        return [$accountId, $key];
    }

    private function testSeed(Request $request): ?string
    {
        return $this->testSeedAllowed ? $request->header('X-Arcantis-Test-Seed') : null;
    }

    /** @param array<string, mixed> $body */
    private static function combatRef(array $body): string
    {
        $ref = $body['combatRef'] ?? null;
        if (!is_string($ref) || preg_match(self::UUID, $ref) !== 1) {
            throw self::invalid('combatRef', 'Ungültige Kampfreferenz.');
        }
        return $ref;
    }

    /** @param array<string, mixed> $body */
    private static function counter(array $body, string $field): int
    {
        $v = $body[$field] ?? null;
        if (!is_int($v) || $v < 0) {
            throw self::invalid($field, 'Bitte gib eine ganze Zahl ab 0 an.');
        }
        return $v;
    }

    private static function card(mixed $v): ?string
    {
        return is_string($v) && preg_match(self::CARD, $v) === 1 ? $v : null;
    }

    private static function invalid(string $field, string $message): HttpException
    {
        return HttpException::badRequest('validation', 'Bitte prüfe deine Eingaben.', [$field => $message]);
    }

    /** @param array{status: int, body: array<string, mixed>} $result */
    private static function respond(array $result): Response
    {
        $body = $result['body'];
        $error = $body['error'] ?? null;
        if ($result['status'] >= 400 && is_array($error)) {
            $details = isset($body['state']) && is_array($body['state']) ? ['state' => $body['state']] : [];
            return Response::error($result['status'], (string) ($error['code'] ?? 'error'), (string) ($error['message'] ?? ''), $details);
        }
        return Response::json($body, $result['status']);
    }
}
