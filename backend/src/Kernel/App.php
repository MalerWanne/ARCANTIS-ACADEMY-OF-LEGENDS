<?php

declare(strict_types=1);

namespace Arcantis\Kernel;

use Arcantis\Domain\Account\AccountService;
use Arcantis\Domain\Character\CharacterService;
use Arcantis\Domain\Security\Authorizer;
use Arcantis\Domain\Security\Csrf;
use Arcantis\Domain\Security\PasswordHasher;
use Arcantis\Domain\Security\RateLimiter;
use Arcantis\Domain\Security\SessionManager;
use Arcantis\Domain\System\Audit;
use Arcantis\Domain\System\Settings;
use Arcantis\Domain\Combat\CombatRecovery;
use Arcantis\Domain\Combat\CombatRepository;
use Arcantis\Domain\Combat\CombatService;
use Arcantis\Domain\Combat\CombatState;
use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\World\ContentRepository;
use Arcantis\Domain\World\WorldService;
use Arcantis\Http\Controller\AuthController;
use Arcantis\Http\Controller\CharacterController;
use Arcantis\Http\Controller\ClientErrorController;
use Arcantis\Http\Controller\CombatController;
use Arcantis\Http\Controller\SystemController;
use Arcantis\Http\Controller\WorldController;
use Arcantis\Infra\Clock;
use Arcantis\Infra\Config;
use Arcantis\Infra\Crypto;
use Arcantis\Infra\Database;
use Arcantis\Infra\Logger;

/**
 * Zusammenbau aller Dienste (ein Request = eine App-Instanz) und Request-Pipeline:
 * Sicherheitsheader → Routing → Wartungsmodus → CSRF → Session → Controller → Fehlerabbildung.
 */
final class App
{
    public readonly Database $db;
    public readonly Clock $clock;
    public readonly Crypto $crypto;
    public readonly Logger $logger;
    public readonly Settings $settings;
    public readonly Authorizer $authorizer;
    public readonly SessionManager $sessions;
    public readonly RateLimiter $limiter;
    public readonly Audit $audit;
    public readonly AccountService $accounts;
    public readonly CharacterService $characters;
    public readonly WorldService $world;
    private readonly Csrf $csrf;
    private readonly Router $router;
    private ?CombatService $combatService = null;
    private ?CombatRecovery $combatRecovery = null;
    /** Inhaltsverzeichnis (Karten, Zauber, Gegner); `paths.content` nur für Tests mit temporären Inhalten, sonst content/. */
    private readonly string $contentRoot;

    public function __construct(public readonly Config $config, ?Database $db = null, ?Clock $clock = null)
    {
        $this->clock = $clock ?? new Clock();
        $this->db = $db ?? Database::connect([
            'host' => $config->string('db.host', 'localhost'),
            'port' => (int) $config->get('db.port', 3306),
            'name' => $config->string('db.name'),
            'user' => $config->string('db.user'),
            'password' => $config->string('db.password'),
        ]);
        $this->crypto = Crypto::fromBase64($config->string('app.key'));
        $this->logger = new Logger(ARCANTIS_ROOT . '/storage/logs');
        $this->settings = new Settings($this->db);
        $this->authorizer = new Authorizer($this->db);
        $secure = $config->bool('session.secure', true);
        $this->sessions = new SessionManager($this->db, $this->crypto, $this->clock, $secure ? '__Host-arc_sid' : 'arc_sid', $secure);
        $this->limiter = new RateLimiter($this->db, $this->clock);
        $this->audit = new Audit($this->db);
        $this->accounts = new AccountService($this->db, new PasswordHasher(), $this->sessions, $this->limiter, $this->settings, $this->authorizer, $this->audit, $this->crypto, $this->clock);
        $this->characters = new CharacterService($this->db, $this->settings);
        $this->contentRoot = $config->string('paths.content', ARCANTIS_ROOT . '/content');
        $this->world = new WorldService($this->db, $this->clock, new ContentRepository($this->contentRoot), new CombatState($this->db), null,
            fn (int $characterId) => $this->combatRecovery()->checkCharacter($characterId),
            $this->grantPendingRewards(...));
        /** @var list<string> $origins */
        $origins = (array) $config->get('app.allowed_origins', []);
        $this->csrf = new Csrf($origins);
        $this->router = new Router();
        $this->routes();
    }

    /**
     * Kampfdienst, erst bei Bedarf gebaut (lädt und prüft die Kampfinhalte aus content/ und shared/data – nur für
     * Kampfanfragen nötig). Testseed nur laut CombatService::testSeedAllowed, Fehler der Engine ins Anwendungslog.
     */
    public function combat(): CombatService
    {
        return $this->combatService ??= new CombatService(
            $this->db,
            $this->clock,
            $this->crypto,
            new ContentRepository($this->contentRoot),
            $this->world,
            CombatContent::load($this->contentRoot, ARCANTIS_ROOT . '/shared/data'),
            CombatService::testSeedAllowed($this->config),
            $this->logger,
        );
    }

    /** Kampf-Recovery für schreibende Weltanfragen (Ruling 24), erst bei Bedarf gebaut; lädt keine Kampfinhalte. */
    public function combatRecovery(): CombatRecovery
    {
        return $this->combatRecovery ??= new CombatRecovery($this->db, $this->clock, $this->crypto, new ContentRepository($this->contentRoot), $this->logger);
    }

    /**
     * Haken der Welt für ausstehende Kampfbelohnungen (Entscheidung E1, M3-C Task 3): ohne ausstehende Belohnung nur eine
     * ungesperrte Abfrage, der Kampfdienst (lädt die Kampfinhalte) entsteht erst bei Bedarf. Scheitert schon sein Aufbau
     * (z. B. Kampfinhalte nicht ladbar), wird das geloggt und die Weltanfrage läuft ohne Vergabe weiter – die Belohnung
     * bleibt ausstehend, der Spieler wird nicht mit 500 blockiert. Datenbankfehler bleiben Fehler.
     * @return array<string, mixed>|null
     */
    private function grantPendingRewards(int $characterId): ?array
    {
        if (CombatRepository::pendingRewardIds($this->db, $characterId) === []) {
            return null;
        }
        try {
            $combat = $this->combat();
        } catch (\Throwable $e) {
            if (CombatRecovery::mustPropagate($e)) {
                throw $e;
            }
            $this->logger->error('combat_reward_pending_failed', ['characterId' => $characterId, 'type' => $e::class, 'msg' => $e->getMessage()]);
            return null;
        }
        return $combat->grantPendingRewards($characterId);
    }

    /** @return list<string> Methode und Pfadmuster aller registrierten Routen. */
    public function routePaths(): array
    {
        return $this->router->patterns();
    }

    private function routes(): void
    {
        $system = new SystemController($this);
        $auth = new AuthController($this);
        $chars = new CharacterController($this);
        $world = new WorldController($this);
        $clientErrors = new ClientErrorController($this);
        $combat = new CombatController($this);
        $r = $this->router;
        $r->add('GET', '/api/v1/status', $system->status(...));
        $r->add('GET', '/api/v1/news', $system->news(...));
        $r->add('GET', '/api/v1/auth/csrf', $auth->csrf(...));
        $r->add('POST', '/api/v1/auth/register', $auth->register(...));
        $r->add('POST', '/api/v1/auth/login', $auth->login(...));
        $r->add('POST', '/api/v1/auth/logout', $auth->logout(...), true);
        $r->add('GET', '/api/v1/auth/me', $auth->me(...), true);
        $r->add('GET', '/api/v1/characters', $chars->list(...), true);
        $r->add('POST', '/api/v1/characters', $chars->create(...), true);
        $r->add('POST', '/api/v1/characters/{id}/select', $chars->select(...), true);
        $r->add('POST', '/api/v1/characters/{id}/delete', $chars->delete(...), true);
        $r->add('GET', '/api/v1/world/state', $world->state(...), true);
        $r->add('POST', '/api/v1/world/sync', $world->sync(...), true);
        $r->add('POST', '/api/v1/world/portal', $world->portal(...), true);
        $r->add('POST', '/api/v1/world/talk', $world->talk(...), true);
        $r->add('POST', '/api/v1/world/choose', $world->choose(...), true);
        $r->add('POST', '/api/v1/world/discover', $world->discover(...), true);
        $r->add('POST', '/api/v1/world/prolog-complete', $world->prologComplete(...), true);
        $r->add('POST', '/api/v1/world/arrival-complete', $world->arrivalComplete(...), true);
        $r->add('POST', '/api/v1/client-errors', $clientErrors->report(...), true);
        $r->add('POST', '/api/v1/combat/start', $combat->start(...), true);
        $r->add('POST', '/api/v1/combat/tutorial/start', $combat->tutorialStart(...), true);
        $r->add('POST', '/api/v1/combat/tutorial/skip', $combat->tutorialSkip(...), true);
        $r->add('POST', '/api/v1/combat/resume', $combat->resume(...), true);
        $r->add('POST', '/api/v1/combat/exchange', $combat->exchange(...), true);
        $r->add('POST', '/api/v1/combat/action', $combat->action(...), true);
        $r->add('POST', '/api/v1/combat/flee', $combat->flee(...), true);
        $r->add('POST', '/api/v1/combat/abandon', $combat->abandon(...), true);
        $r->add('GET', '/api/v1/combat/state', $combat->state(...), true);
    }

    public function handle(Request $request): Response
    {
        $started = hrtime(true);
        try {
            $route = $this->router->match($request->method, $request->path);
            $request->params = $route['params'];
            $this->csrf->verify($request);
            if ($route['auth']) {
                $session = $this->sessions->resolve($request->cookies[$this->sessions->cookieName] ?? null);
                if ($session === null) {
                    throw HttpException::unauthorized();
                }
                $request->attributes['session'] = $session;
                if ($this->settings->bool('maintenance.enabled') && !$this->authorizer->can($session['account_id'], 'admin.access')) {
                    throw new HttpException(503, 'maintenance', (string) $this->settings->get('maintenance.message'));
                }
            }
            $response = ($route['handler'])($request);
        } catch (HttpException $e) {
            $response = Response::error($e->status, $e->errorCode, $e->getMessage(), $e->details);
            if ($e->status === 429 && isset($e->details['retryAfter'])) {
                $response->headers['Retry-After'] = (string) $e->details['retryAfter'];
            }
        } catch (\Throwable $e) {
            $ref = substr(bin2hex(random_bytes(4)), 0, 8);
            $this->logger->error('unhandled', ['ref' => $ref, 'type' => $e::class, 'msg' => $e->getMessage(), 'at' => $e->getFile() . ':' . $e->getLine()]);
            $response = Response::error(500, 'server_error', 'Ein unerwarteter Fehler ist aufgetreten. Referenz: ' . $ref);
        }
        $response->headers['Cache-Control'] = 'no-store';
        $response->headers['X-Content-Type-Options'] = 'nosniff';
        $response->headers['Server-Timing'] = 'app;dur=' . round((hrtime(true) - $started) / 1e6, 1);
        return $response;
    }

    /** Stellt sicher, dass der Client ein CSRF-Cookie besitzt. */
    public function ensureCsrfCookie(Request $request, Response $response): string
    {
        $token = $request->cookies[Csrf::COOKIE] ?? '';
        if (strlen($token) < 32) {
            $token = Crypto::token(32);
            $response->withCookie(Csrf::COOKIE, $token, [
                'httpOnly' => false,
                'sameSite' => 'Strict',
                'secure' => $this->sessions->secureCookie,
                'expires' => $this->clock->timestamp() + SessionManager::LIFETIME,
            ]);
        }
        return $token;
    }
}
