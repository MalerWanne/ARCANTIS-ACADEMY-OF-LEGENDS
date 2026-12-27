<?php

declare(strict_types=1);

namespace Arcantis\Domain\World;

use Arcantis\Domain\Character\CharacterStats;
use Arcantis\Domain\Combat\CombatLock;
use Arcantis\Domain\Combat\CombatRepository;
use Arcantis\Domain\Combat\CombatState;
use Arcantis\Domain\Content\SharedData;
use Arcantis\Infra\Clock;
use Arcantis\Infra\Database;
use Arcantis\Kernel\HttpException;

/**
 * Serverautoritative Welt: Position, Bewegungsprüfung, Kartenwechsel, NPC-Dialoge, Fortschritts-Flags.
 *
 * Bewegung: Der Client schickt gebündelte Wegpunkte. Jede Strecke verbraucht Zeit auf der
 * „Bewegungsuhr“ des Charakters (Strecke / Höchstgeschwindigkeit). Das Guthaben ist auf
 * BANK_SECONDS gedeckelt, damit Netzschwankungen abgefangen werden, aber keine Strecke
 * angespart werden kann. Wände werden in 0,25-Kachel-Schritten geprüft. Bei Verstößen wird
 * am letzten gültigen Punkt angehalten, die korrigierte Position zurückgegeben und ein
 * Anti-Cheat-Ereignis zur Prüfung gespeichert – keine automatische Sperre.
 */
final class WorldService
{
    /** Neue Figuren beginnen auf dem Akademieplatz am Ankunftspunkt (Ankunftssequenz, Vaelorian steht davor). */
    public const START_MAP = 'arcantis.plaza';
    public const START_SPAWN = 'arrival';
    /** Gesetzt, sobald die Ankunftssequenz gesehen oder übersprungen wurde; danach nie wieder erzwungen. */
    public const ARRIVAL_FLAG = 'arrival_seen';
    /** Laufgeschwindigkeit des Clients (Kacheln/s) – nur zur Dokumentation, maßgeblich ist MAX_SPEED. */
    public const CLIENT_SPEED = 3.2;
    /** Höchstgeschwindigkeit inkl. Toleranz: 3,5 Kacheln/s × 1,35. */
    public const MAX_SPEED = 4.725;
    public const BANK_SECONDS = 2.5;
    public const MAX_PATH_POINTS = 40;
    public const TALK_RANGE = 2.2;
    public const DIALOGUE_RANGE = 3.0;
    public const PORTAL_RANGE = 1.0;
    private const FLAG_PATTERN = '/^[a-z0-9_.:]{1,64}$/';
    /** Flag einer gefundenen Entdeckung: discovered:<key> (öffnet auch versteckte Durchgänge mit requiresFlag). */
    public const DISCOVERY_PREFIX = 'discovered:';

    private readonly CombatLock $combatLock;
    /** @var array<string, mixed>|null in der laufenden Anfrage ausgezahlte ausstehende Kampfbelohnung (E1), siehe withGrant() */
    private ?array $granted = null;

    /**
     * @param \Closure(int): void|null $afterLock Nur für Tests: Haltepunkt direkt nach der Kampfsperre jeder
     *        schreibenden Transaktion (z. B. um aus einer zweiten Verbindung die Sperrreihenfolge zu prüfen).
     * @param \Closure(int): void|null $recoverCombat Kampf-Recovery (CombatRecovery::checkCharacter, M3-B Task 11): wird
     *        gerufen, wenn die Figur einer schreibenden Weltanfrage im Kampf ist; gibt verwaiste/ungültige/beendete Kämpfe
     *        frei. Als Closure, weil CombatRecovery selbst auf der Welt aufbaut (kein Konstruktorzyklus).
     * @param \Closure(int): (array<string, mixed>|null)|null $grantPendingRewards Entscheidung E1 (M3-C Task 3,
     *        CombatService::grantPendingRewards): zahlt in der Transaktion einer schreibenden Weltanfrage einer freien Figur
     *        ausstehende Siegbelohnungen aus (Sieg beim Cron-Nachholen bzw. gescheiterter Belohnungsschritt); das Ergebnis
     *        erscheint als `rewardsGranted` in genau dieser Antwort. Als Closure, damit der Kampfdienst nur bei Bedarf entsteht.
     */
    public function __construct(
        private readonly Database $db,
        private readonly Clock $clock,
        private readonly ContentRepository $content,
        private readonly CombatState $combat,
        private readonly ?\Closure $afterLock = null,
        private readonly ?\Closure $recoverCombat = null,
        private readonly ?\Closure $grantPendingRewards = null,
    ) {
        $this->combatLock = new CombatLock($db);
    }

    /**
     * ERSTE Anweisung jeder schreibenden Welttransaktion (Sperrreihenfolge: Kampfzeile → Position → …).
     * Im Kampf ruht die Welt: 409 in_combat, noch bevor die Position gesperrt oder eine Bewegung geprüft wird – eine im
     * Kampf abgelehnte Sync-Anfrage ist kein Verstoß und erzeugt kein anti_cheat_events. Weil die Kampfzeile bis zum
     * Ende der Transaktion gesperrt bleibt, kann kein gleichzeitiger Kampfbeginn die Figur „unter der Hand“ bewegen.
     * GET /world/state ruft dies NICHT auf (liest nur, schreibt keine Kampfzeile).
     *
     * Ist die Figur im Kampf, prüft zuerst die Kampf-Recovery (Ruling 24) in DIESER Transaktion: ein verwaister,
     * beendeter, beschädigter oder seit 24 h pausierter Kampf wird freigegeben und die Anfrage läuft normal weiter; ein
     * gültiger laufender Kampf bleibt unverändert (409 in_combat, die Recovery hat dann nichts geschrieben).
     *
     * Ist die Figur frei und $grant gesetzt (Haupttransaktion der Anfrage, nicht moveFirst), zahlt der Haken
     * $grantPendingRewards ausstehende Siegbelohnungen in DIESER Transaktion aus (E1): scheitert die Anfrage danach, rollt
     * die Vergabe mit zurück und bleibt ausstehend; gelingt sie, trägt ihre Antwort `rewardsGranted` (withGrant()).
     */
    private function lockWorld(int $characterId, bool $grant = true): void
    {
        if ($grant) {
            $this->granted = null;
        }
        $status = $this->combatLock->acquire($characterId)['status'];
        if ($status === 'in_combat' && $this->recoverCombat !== null) {
            ($this->recoverCombat)($characterId);
            $status = $this->combatLock->acquire($characterId)['status'];
        }
        if ($status === 'in_combat') {
            throw HttpException::conflict('in_combat', 'Du befindest dich gerade in einem Kampf.');
        }
        if ($grant && $this->grantPendingRewards !== null) {
            $this->granted = ($this->grantPendingRewards)($characterId);
        }
        if ($this->afterLock !== null) {
            ($this->afterLock)($characterId);
        }
    }

    /**
     * Ausgewählter, nicht gelöschter Charakter des Accounts (Besitz über die Session).
     * @return array{id: int, name: string, school: string, level: int, xp: int, appearance: mixed, map_key: string} */
    public function selectedCharacter(int $accountId): array
    {
        $row = $this->db->one(
            'SELECT c.id, c.name, c.school, c.level, c.xp, c.appearance, c.map_key
               FROM accounts a JOIN characters c ON c.id = a.last_character_id AND c.account_id = a.id
              WHERE a.id = ? AND c.deleted_at IS NULL',
            [$accountId],
        );
        if ($row === null) {
            throw HttpException::conflict('no_character', 'Bitte wähle zuerst einen Charakter.');
        }
        return [
            'id' => (int) $row['id'],
            'name' => (string) $row['name'],
            'school' => (string) $row['school'],
            'level' => (int) $row['level'],
            'xp' => (int) $row['xp'],
            'appearance' => json_decode((string) $row['appearance'], true),
            'map_key' => (string) $row['map_key'],
        ];
    }

    /** @return array<string, mixed> */
    public function state(int $accountId): array
    {
        $char = $this->selectedCharacter($accountId);
        $pos = $this->db->transaction(function () use ($char): array {
            $pos = $this->lockPositionRow($char);
            // Im Kampf versetzt auch die Ankunft die Figur nicht (GET schreibt dann keine Position).
            if ($this->hasFlag($char['id'], self::ARRIVAL_FLAG) || $this->combat->isInCombat($char['id'])) {
                return $pos;
            }
            return $this->placeForArrival($char, $pos);
        });
        $char['map_key'] = $pos['map'];
        return $this->snapshot($char, $pos);
    }

    /**
     * Ohne arrival_seen beginnt die Welt mit der Ankunftssequenz: Die Figur steht am Ankunftspunkt des Akademieplatzes,
     * wo Vaelorian sie begrüßt. Das gilt auch für Bestandsfiguren mit gespeicherter Position (einmalig, bis das Flag
     * gesetzt ist) und nach einem Neuladen mitten in der Sequenz. Offene Gespräche verfallen wie bei einem Kartenwechsel.
     * @param array{id: int, map_key: string} $char
     * @param array{map: string, x: float, y: float, dir: string, clock: float} $pos
     * @return array{map: string, x: float, y: float, dir: string, clock: float}
     */
    private function placeForArrival(array $char, array $pos): array
    {
        $map = $this->mapOrFail(self::START_MAP);
        $spawn = $map->spawns[self::START_SPAWN] ?? throw new \UnexpectedValueException('Ankunftspunkt fehlt: ' . self::START_MAP);
        if ($pos['map'] === $map->key && $pos['x'] === $spawn['x'] && $pos['y'] === $spawn['y'] && $pos['dir'] === $spawn['dir']) {
            return $pos;
        }
        $new = ['map' => $map->key, 'x' => $spawn['x'], 'y' => $spawn['y'], 'dir' => $spawn['dir'], 'clock' => $pos['clock']];
        $this->savePosition($char['id'], $new);
        $this->db->run('UPDATE characters SET map_key = ? WHERE id = ?', [$map->key, $char['id']]);
        $this->db->run('DELETE FROM character_dialogue_state WHERE character_id = ?', [$char['id']]);
        return $new;
    }

    /**
     * @param mixed $path
     * @return array<string, mixed>
     */
    public function sync(int $accountId, string $mapKey, mixed $path, string $dir): array
    {
        $char = $this->selectedCharacter($accountId);
        return $this->granting(fn (): array => $this->db->transaction(function () use ($char, $mapKey, $path, $dir): array {
            $this->lockWorld($char['id']);
            $pos = $this->lockPosition($char);
            $result = $this->applyMove($char, $pos, $mapKey, $path, $dir);
            return ['position' => self::presentPos($result['pos']), 'corrected' => $result['corrected']];
        }));
    }

    /**
     * Kartenwechsel über ein Portal; optional vorher die letzten Wegpunkte anwenden.
     * @param mixed $path
     * @return array<string, mixed>
     */
    public function usePortal(int $accountId, string $portalName, string $mapKey, mixed $path, string $dir): array
    {
        $char = $this->selectedCharacter($accountId);
        $this->moveFirst($char, $mapKey, $path, $dir);
        return $this->granting(function () use ($char, $portalName): array {
            return $this->portalSnapshot($char, $portalName);
        });
    }

    /**
     * Portaltransaktion und Kartenschnappschuss (usePortal, innerhalb von granting()).
     * @param array{id: int, name: string, school: string, level: int, xp: int, appearance: mixed, map_key: string} $char
     * @return array<string, mixed>
     */
    private function portalSnapshot(array $char, string $portalName): array
    {
        $pos = $this->db->transaction(function () use ($char, $portalName): array {
            $this->lockWorld($char['id']);
            $pos = $this->lockPosition($char);
            $map = $this->mapOrFail($pos['map']);
            if (!isset($map->portals[$portalName])) {
                throw HttpException::notFound('Diesen Durchgang gibt es hier nicht.');
            }
            $portal = $map->portals[$portalName];
            if ($map->distanceToPortal($portalName, $pos['x'], $pos['y']) > self::PORTAL_RANGE) {
                throw new HttpException(409, 'portal_far', 'Du bist zu weit vom Durchgang entfernt.', ['position' => self::presentPos($pos)]);
            }
            // Versperrte Bereiche (Barrieren) haben keine Zielkarte: sie bleiben auch mit gesetztem Flag zu.
            $target = $this->content->map($portal['target']);
            if ($target === null || ($portal['requiresFlag'] !== null && !$this->hasFlag($char['id'], $portal['requiresFlag']))) {
                throw new HttpException(403, 'portal_locked', $portal['lockedText'] ?? 'Dieser Weg ist noch versperrt.');
            }
            $spawn = $target->spawns[$portal['targetSpawn']] ?? throw new \UnexpectedValueException('Zielpunkt fehlt: ' . $portal['targetSpawn']);
            $new = ['map' => $target->key, 'x' => $spawn['x'], 'y' => $spawn['y'], 'dir' => $spawn['dir'], 'clock' => $this->clock->micro() - self::BANK_SECONDS];
            $this->savePosition($char['id'], $new);
            $this->db->run('UPDATE characters SET map_key = ? WHERE id = ?', [$target->key, $char['id']]);
            $this->db->run('DELETE FROM character_dialogue_state WHERE character_id = ?', [$char['id']]);
            $this->setFlag($char['id'], 'visited:' . $target->key);
            return $new;
        });
        $char['map_key'] = $pos['map'];
        return $this->snapshot($char, $pos);
    }

    /**
     * @param mixed $path
     * @return array<string, mixed>
     */
    public function talk(int $accountId, string $npcKey, string $mapKey, mixed $path, string $dir): array
    {
        $char = $this->selectedCharacter($accountId);
        $this->moveFirst($char, $mapKey, $path, $dir);
        return $this->granting(fn (): array => $this->db->transaction(function () use ($char, $npcKey): array {
            $this->lockWorld($char['id']);
            $pos = $this->lockPosition($char);
            $npc = $this->npcInRange($npcKey, $pos, self::TALK_RANGE);
            $dialogue = $this->content->dialogue($npcKey) ?? throw HttpException::notFound('Diese Person hat gerade nichts zu sagen.');
            $flags = $this->flags($char['id']);
            $nodeKey = null;
            foreach ((array) $dialogue['entries'] as $entry) {
                if ($this->conditionMet($entry['if'] ?? null, $flags, $char['school'])) {
                    $nodeKey = (string) $entry['node'];
                    break;
                }
            }
            if ($nodeKey === null || !isset($dialogue['nodes'][$nodeKey])) {
                throw HttpException::notFound('Diese Person hat gerade nichts zu sagen.');
            }
            $this->storeDialogue($char['id'], $npcKey, $nodeKey);
            return ['dialogue' => $this->presentNode($char, $npc, $dialogue, $nodeKey, $flags), 'position' => self::presentPos($pos)];
        }));
    }

    /** @return array<string, mixed> */
    public function choose(int $accountId, string $npcKey, string $nodeKey, int $choice): array
    {
        $char = $this->selectedCharacter($accountId);
        return $this->granting(fn (): array => $this->db->transaction(function () use ($char, $npcKey, $nodeKey, $choice): array {
            $this->lockWorld($char['id']);
            $pos = $this->lockPosition($char);
            $npc = $this->npcInRange($npcKey, $pos, self::DIALOGUE_RANGE);
            $stored = $this->db->scalar(
                'SELECT node_key FROM character_dialogue_state WHERE character_id = ? AND npc_key = ? FOR UPDATE',
                [$char['id'], $npcKey],
            );
            if ($stored === null || (string) $stored !== $nodeKey) {
                throw HttpException::conflict('dialogue_state', 'Dieses Gespräch ist nicht mehr aktuell. Sprich die Person erneut an.');
            }
            $dialogue = (array) $this->content->dialogue($npcKey);
            $flags = $this->flags($char['id']);
            $option = $dialogue['nodes'][$nodeKey]['choices'][$choice] ?? null;
            if (!is_array($option) || !$this->conditionMet($option['if'] ?? null, $flags, $char['school'])) {
                throw HttpException::badRequest('invalid_choice', 'Diese Antwort steht nicht zur Wahl.');
            }
            foreach ((array) ($option['effects'] ?? []) as $effect) {
                if (isset($effect['setFlag'])) {
                    $this->setFlag($char['id'], (string) $effect['setFlag']);
                }
            }
            $flags = $this->flags($char['id']);
            $next = $option['next'] ?? null;
            if ($next === null) {
                $this->db->run('DELETE FROM character_dialogue_state WHERE character_id = ? AND npc_key = ?', [$char['id'], $npcKey]);
                $dialogueOut = null;
            } else {
                $next = (string) $next;
                if (!isset($dialogue['nodes'][$next])) {
                    throw new \UnexpectedValueException('Dialogknoten fehlt: ' . $npcKey . '/' . $next);
                }
                $this->storeDialogue($char['id'], $npcKey, $next);
                $dialogueOut = $this->presentNode($char, $npc, $dialogue, $next, $flags);
            }
            return ['dialogue' => $dialogueOut, 'flags' => $flags, 'tutorial' => $this->tutorialState($flags)];
        }));
    }

    /** @return array<string, mixed> */
    public function completeProlog(int $accountId): array
    {
        $char = $this->selectedCharacter($accountId);
        return $this->granting(function () use ($char): array {
            $this->db->transaction(function () use ($char): void {
                $this->lockWorld($char['id']);
                $this->setFlag($char['id'], 'prolog_seen');
            });
            return ['flags' => $this->flags($char['id'])];
        });
    }

    /**
     * Ankunftssequenz gesehen oder übersprungen; idempotent (INSERT IGNORE).
     * @return array<string, mixed>
     */
    public function completeArrival(int $accountId): array
    {
        $char = $this->selectedCharacter($accountId);
        return $this->granting(function () use ($char): array {
            $this->db->transaction(function () use ($char): void {
                $this->lockWorld($char['id']);
                $this->setFlag($char['id'], self::ARRIVAL_FLAG);
            });
            return ['flags' => $this->flags($char['id'])];
        });
    }

    /**
     * Entdeckung lesen/untersuchen: optional zuerst die mitgeschickten Wegpunkte anwenden (wie beim Ansprechen),
     * dann Karte und Abstand (≤ range) zur gespeicherten Position prüfen. Setzt discovered:<key> (INSERT IGNORE);
     * wiederholtes Lesen liefert den Text erneut mit firstTime = false. Keine Belohnung (kein Gold, keine XP).
     * @param mixed $path
     * @return array<string, mixed> {discovery: {key, title, text, kind}, firstTime: bool, count: int, rewardsGranted?}
     */
    public function discover(int $accountId, string $key, string $mapKey, mixed $path, string $dir): array
    {
        $char = $this->selectedCharacter($accountId);
        $found = $this->content->discovery($key) ?? throw HttpException::notFound('Hier gibt es nichts zu entdecken.');
        $this->moveFirst($char, $mapKey, $path, $dir);
        return $this->granting(fn (): array => $this->db->transaction(function () use ($char, $found): array {
            $this->lockWorld($char['id']);
            $pos = $this->lockPosition($char);
            if ($found['map'] !== $pos['map']) {
                throw new HttpException(409, 'wrong_map', 'Das befindet sich nicht auf dieser Karte.', ['position' => self::presentPos($pos)]);
            }
            if (hypot($found['x'] - $pos['x'], $found['y'] - $pos['y']) > $found['range']) {
                throw new HttpException(409, 'too_far', 'Geh etwas näher heran.', ['position' => self::presentPos($pos)]);
            }
            $inserted = $this->db->run(
                'INSERT IGNORE INTO character_flags (character_id, flag_key, set_at) VALUES (?, ?, UTC_TIMESTAMP(3))',
                [$char['id'], self::DISCOVERY_PREFIX . $found['key']],
            )->rowCount();
            return [
                'discovery' => ['key' => $found['key'], 'title' => $found['title'], 'text' => $found['text'], 'kind' => $found['kind']],
                'firstTime' => $inserted === 1,
                'count' => $this->discoveryProgress($this->flags($char['id']))['found'],
            ];
        }));
    }

    /**
     * Fortschritt der Entdeckungen (Grundlage für spätere Erfolge): gezählt werden nur Flags zu Entdeckungen,
     * die es in den Inhalten (noch) gibt.
     * @param list<string> $flags
     * @return array{found: int, total: int}
     */
    public function discoveryProgress(array $flags): array
    {
        $all = $this->content->discoveries();
        $found = 0;
        foreach ($flags as $flag) {
            if (str_starts_with($flag, self::DISCOVERY_PREFIX) && isset($all[substr($flag, strlen(self::DISCOVERY_PREFIX))])) {
                $found++;
            }
        }
        return ['found' => $found, 'total' => count($all)];
    }

    // ---------------------------------------------------------------- Bewegung

    /**
     * Wendet mitgeschickte Wegpunkte in einer eigenen Transaktion an, damit die (ggf. korrigierte)
     * Position auch dann gespeichert bleibt, wenn die folgende Aktion abgelehnt wird.
     * @param array{id: int, map_key: string} $char
     */
    private function moveFirst(array $char, string $mapKey, mixed $path, string $dir): void
    {
        if ($path === null) {
            return;
        }
        $this->db->transaction(function () use ($char, $mapKey, $path, $dir): void {
            $this->lockWorld($char['id'], false);
            $this->applyMove($char, $this->lockPosition($char), $mapKey, $path, $dir);
        });
    }

    /**
     * @param array{id: int} $char
     * @param array{map: string, x: float, y: float, dir: string, clock: float} $pos
     * @return array{pos: array{map: string, x: float, y: float, dir: string, clock: float}, corrected: bool}
     */
    private function applyMove(array $char, array $pos, string $mapKey, mixed $path, string $dir): array
    {
        if ($mapKey !== $pos['map']) {
            throw new HttpException(409, 'wrong_map', 'Du befindest dich auf einer anderen Karte.', ['position' => self::presentPos($pos)]);
        }
        if (!is_array($path) || !array_is_list($path) || count($path) > self::MAX_PATH_POINTS) {
            throw HttpException::badRequest('invalid_path', 'Ungültige Bewegungsdaten.');
        }
        $points = [];
        foreach ($path as $point) {
            if (!is_array($point) || count($point) !== 2 || !is_numeric($point[0] ?? null) || !is_numeric($point[1] ?? null)) {
                throw HttpException::badRequest('invalid_path', 'Ungültige Bewegungsdaten.');
            }
            $points[] = [round((float) $point[0], 3), round((float) $point[1], 3)];
        }

        $map = $this->mapOrFail($pos['map']);
        $now = $this->clock->micro();
        $budget = min(max(0.0, $now - $pos['clock']), self::BANK_SECONDS) * self::MAX_SPEED;
        $used = 0.0;
        $x = $pos['x'];
        $y = $pos['y'];
        $violation = null;
        foreach ($points as [$px, $py]) {
            $step = hypot($px - $x, $py - $y);
            if (!$map->isWalkable($px, $py) || !$map->segmentClear($x, $y, $px, $py)) {
                $violation = ['kind' => 'move_blocked', 'at' => [$px, $py]];
                break;
            }
            if ($used + $step > $budget + 1e-6) {
                $violation = ['kind' => 'move_speed', 'at' => [$px, $py], 'budget' => round($budget, 3), 'attempted' => round($used + $step, 3)];
                break;
            }
            $used += $step;
            $x = $px;
            $y = $py;
        }

        $remaining = min(max(0.0, $now - $pos['clock']), self::BANK_SECONDS) - $used / self::MAX_SPEED;
        $new = [
            'map' => $pos['map'],
            'x' => $x,
            'y' => $y,
            'dir' => in_array($dir, MapGrid::DIRS, true) ? $dir : $pos['dir'],
            'clock' => $now - max(0.0, $remaining),
        ];
        $this->savePosition($char['id'], $new);
        if ($violation !== null) {
            $this->report($char['id'], $violation + ['map' => $pos['map'], 'from' => [$pos['x'], $pos['y']], 'stoppedAt' => [$x, $y]]);
        }
        return ['pos' => $new, 'corrected' => $violation !== null];
    }

    /**
     * Rahmen jeder schreibenden Weltanfrage mit Vergabe-Merker: Antwort per withGrant() ergänzen und den Merker auch
     * auf Fehlerpfaden (Ausnahme in oder nach der Transaktion) leeren, damit ein langlebiger Prozess (Tests, Worker)
     * keine zurückgerollte Vergabe in die nächste Antwort trägt.
     * @param \Closure(): array<string, mixed> $work
     * @return array<string, mixed>
     */
    private function granting(\Closure $work): array
    {
        try {
            return $this->withGrant($work());
        } finally {
            $this->granted = null;
        }
    }

    /**
     * Antwort einer schreibenden Weltanfrage um die in ihr ausgezahlte ausstehende Kampfbelohnung ergänzen
     * (`rewardsGranted`, nur in der Anfrage, die vergeben hat) und den Merker leeren.
     * @param array<string, mixed> $result
     * @return array<string, mixed>
     */
    private function withGrant(array $result): array
    {
        if ($this->granted !== null) {
            $result['rewardsGranted'] = $this->granted;
        }
        $this->granted = null;
        return $result;
    }

    /**
     * Liest (und sperrt) die Position; legt sie beim ersten Betreten am Startpunkt an.
     * Öffentlich für CombatGate: nur innerhalb einer Transaktion NACH CombatLock::acquire (Sperrreihenfolge) –
     * erzwungen: ohne acquire in der laufenden Transaktion \LogicException('lock_order').
     * @param array{id: int, map_key: string} $char
     * @return array{map: string, x: float, y: float, dir: string, clock: float}
     */
    public function lockPosition(array $char): array
    {
        CombatLock::assertHeld($this->db, $char['id']);
        return $this->lockPositionRow($char);
    }

    /**
     * Wie lockPosition(), aber ohne Reihenfolgeprüfung – nur für GET /world/state (state()): Dieser Lesepfad sperrt
     * bewusst KEINE Kampfzeile (er legt keine an) und nimmt nach der Positionszeile keine weitere Sperre, kann also
     * keinen Zyklus mit der Reihenfolge Kampfzeile → Position bilden.
     * @param array{id: int, map_key: string} $char
     * @return array{map: string, x: float, y: float, dir: string, clock: float}
     */
    private function lockPositionRow(array $char): array
    {
        $row = $this->db->one('SELECT map_key, x, y, dir, move_clock FROM character_positions WHERE character_id = ? FOR UPDATE', [$char['id']]);
        $saved = $row !== null ? $this->content->map((string) $row['map_key']) : null;
        if ($row !== null && $saved !== null) {
            $pos = [
                'map' => $saved->key,
                'x' => (float) $row['x'],
                'y' => (float) $row['y'],
                'dir' => MapGrid::DIRS[(int) $row['dir']] ?? 's',
                'clock' => (float) $row['move_clock'],
            ];
            if ($saved->isWalkable($pos['x'], $pos['y'])) {
                return $pos;
            }
            // Gespeicherte Position liegt (nach einem Kartenumbau) in einer Blockkachel: zum nächsten Startpunkt
            // dieser Karte versetzen und speichern, sonst würde jede Bewegung korrigiert und als Verstoß gemeldet.
            $spawn = $this->nearestSpawn($saved, $pos['x'], $pos['y']);
            $pos = ['map' => $saved->key, 'x' => $spawn['x'], 'y' => $spawn['y'], 'dir' => $spawn['dir'], 'clock' => $pos['clock']];
            $this->savePosition($char['id'], $pos);
            return $pos;
        }
        $map = $this->content->map($char['map_key']) ?? $this->mapOrFail(self::START_MAP);
        $spawn = $map->spawns[self::START_SPAWN] ?? array_values($map->spawns)[0] ?? null;
        if ($spawn === null) {
            throw new \UnexpectedValueException('Karte ohne Startpunkt: ' . $map->key);
        }
        $pos = ['map' => $map->key, 'x' => $spawn['x'], 'y' => $spawn['y'], 'dir' => $spawn['dir'], 'clock' => $this->clock->micro() - self::BANK_SECONDS];
        $this->savePosition($char['id'], $pos);
        if ($map->key !== $char['map_key']) {
            $this->db->run('UPDATE characters SET map_key = ? WHERE id = ?', [$map->key, $char['id']]);
        }
        return $pos;
    }

    /** @return array{x: float, y: float, dir: string} */
    private function nearestSpawn(MapGrid $map, float $x, float $y): array
    {
        $best = null;
        foreach ($map->spawns as $spawn) {
            if ($best === null || hypot($spawn['x'] - $x, $spawn['y'] - $y) < hypot($best['x'] - $x, $best['y'] - $y)) {
                $best = $spawn;
            }
        }
        return $best ?? throw new \UnexpectedValueException('Karte ohne Startpunkt: ' . $map->key);
    }

    /** @param array{map: string, x: float, y: float, dir: string, clock: float} $pos */
    private function savePosition(int $characterId, array $pos): void
    {
        $this->db->run(
            'INSERT INTO character_positions (character_id, map_key, instance_id, x, y, dir, move_clock, updated_at)
             VALUES (?, ?, 1, ?, ?, ?, ?, UTC_TIMESTAMP(3))
             ON DUPLICATE KEY UPDATE map_key = VALUES(map_key), x = VALUES(x), y = VALUES(y), dir = VALUES(dir),
                                     move_clock = VALUES(move_clock), updated_at = VALUES(updated_at)',
            [$characterId, $pos['map'], round($pos['x'], 3), round($pos['y'], 3), (int) array_search($pos['dir'], MapGrid::DIRS, true), round($pos['clock'], 3)],
        );
    }

    /** @param array<string, mixed> $details */
    private function report(int $characterId, array $details): void
    {
        $kind = (string) $details['kind'];
        unset($details['kind']);
        $this->db->run(
            'INSERT INTO anti_cheat_events (character_id, account_id, kind, details, created_at)
             SELECT id, account_id, ?, ?, UTC_TIMESTAMP(3) FROM characters WHERE id = ?',
            [$kind, json_encode($details, JSON_THROW_ON_ERROR), $characterId],
        );
    }

    // ---------------------------------------------------------------- Flags & Dialoge

    /** Gold des Charakters; fehlende Zeile wird lazy mit 0 angelegt. */
    private function gold(int $characterId): int
    {
        $this->db->run('INSERT IGNORE INTO character_wallets (character_id, gold, updated_at) VALUES (?, 0, UTC_TIMESTAMP(3))', [$characterId]);
        return (int) $this->db->scalar('SELECT gold FROM character_wallets WHERE character_id = ?', [$characterId]);
    }

    /** @return list<string> */
    public function flags(int $characterId): array
    {
        /** @var list<string> */
        return array_map(strval(...), array_column($this->db->all('SELECT flag_key FROM character_flags WHERE character_id = ? ORDER BY set_at, flag_key', [$characterId]), 'flag_key'));
    }

    private function hasFlag(int $characterId, string $flag): bool
    {
        return $this->db->scalar('SELECT 1 FROM character_flags WHERE character_id = ? AND flag_key = ?', [$characterId, $flag]) !== null;
    }

    private function setFlag(int $characterId, string $flag): void
    {
        if (preg_match(self::FLAG_PATTERN, $flag) !== 1) {
            throw new \UnexpectedValueException('Ungültiger Flag-Schlüssel: ' . $flag);
        }
        $this->db->run('INSERT IGNORE INTO character_flags (character_id, flag_key, set_at) VALUES (?, ?, UTC_TIMESTAMP(3))', [$characterId, $flag]);
    }

    /**
     * Dialogbedingung: flag, notFlag, school (Schule der Figur laut Datenbank, nie aus der Anfrage) oder all.
     * @param list<string> $flags
     */
    private function conditionMet(mixed $cond, array $flags, string $school): bool
    {
        if ($cond === null) {
            return true;
        }
        if (!is_array($cond)) {
            return false;
        }
        if (isset($cond['flag'])) {
            return in_array((string) $cond['flag'], $flags, true);
        }
        if (isset($cond['notFlag'])) {
            return !in_array((string) $cond['notFlag'], $flags, true);
        }
        if (isset($cond['school'])) {
            return (string) $cond['school'] === $school;
        }
        if (isset($cond['all']) && is_array($cond['all'])) {
            foreach ($cond['all'] as $sub) {
                if (!$this->conditionMet($sub, $flags, $school)) {
                    return false;
                }
            }
            return true;
        }
        return false;
    }

    private function storeDialogue(int $characterId, string $npcKey, string $nodeKey): void
    {
        $this->db->run(
            'INSERT INTO character_dialogue_state (character_id, npc_key, node_key, updated_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))
             ON DUPLICATE KEY UPDATE node_key = VALUES(node_key), updated_at = VALUES(updated_at)',
            [$characterId, $npcKey, $nodeKey],
        );
    }

    /**
     * @param array{map: string, x: float, y: float, dir: string} $pos
     * @return array<string, mixed>
     */
    private function npcInRange(string $npcKey, array $pos, float $range): array
    {
        $npc = $this->content->npc($npcKey);
        if ($npc === null || $npc['map'] !== $pos['map']) {
            throw HttpException::notFound('Diese Person ist nicht hier.');
        }
        if (self::npcDistance($npc, $pos['x'], $pos['y']) > $range) {
            throw new HttpException(409, 'npc_far', 'Geh etwas näher heran.', ['position' => self::presentPos($pos)]);
        }
        return $npc;
    }

    /**
     * Abstand zur Person für die Gesprächsreichweite. Wandernde NPCs (wander: x, y, w, h in Kacheln) bewegen sich nur
     * im Client (kosmetisch, ohne Sync); der Server kennt ihre sichtbare Position nicht und rechnet deshalb mit dem
     * nächsten Punkt des ganzen Wanderbereichs (0 innerhalb). Ohne wander zählt der Heimatpunkt.
     * @param array<string, mixed> $npc
     */
    public static function npcDistance(array $npc, float $x, float $y): float
    {
        $w = $npc['wander'] ?? null;
        if (is_array($w) && is_numeric($w['x'] ?? null) && is_numeric($w['y'] ?? null) && is_numeric($w['w'] ?? null) && is_numeric($w['h'] ?? null)) {
            $rx = (float) $w['x'];
            $ry = (float) $w['y'];
            $dx = max($rx - $x, 0.0, $x - ($rx + (float) $w['w']));
            $dy = max($ry - $y, 0.0, $y - ($ry + (float) $w['h']));
            return hypot($dx, $dy);
        }
        return hypot((float) $npc['x'] - $x, (float) $npc['y'] - $y);
    }

    /**
     * @param array{name: string, school: string} $char
     * @param array<string, mixed> $npc
     * @param array<string, mixed> $dialogue
     * @param list<string> $flags
     * @return array<string, mixed>
     */
    private function presentNode(array $char, array $npc, array $dialogue, string $nodeKey, array $flags): array
    {
        $node = $dialogue['nodes'][$nodeKey];
        $school = null;
        foreach (SharedData::load('schools')['schools'] as $s) {
            if ($s['key'] === $char['school']) {
                $school = $s;
            }
        }
        $replace = [
            '{name}' => $char['name'],
            '{school}' => (string) ($school['name'] ?? ''),
            '{teacher}' => (string) ($school['teacher'] ?? ''),
        ];
        $choices = [];
        foreach ((array) ($node['choices'] ?? []) as $i => $choice) {
            if ($this->conditionMet($choice['if'] ?? null, $flags, $char['school'])) {
                $choices[] = ['id' => (int) $i, 'text' => strtr((string) $choice['text'], $replace), 'ends' => ($choice['next'] ?? null) === null];
            }
        }
        return [
            'npc' => (string) $npc['key'],
            'speaker' => (string) $npc['name'],
            'title' => (string) ($npc['title'] ?? ''),
            'node' => $nodeKey,
            'text' => strtr((string) $node['text'], $replace),
            'choices' => $choices,
        ];
    }

    /**
     * @param list<string> $flags
     * @return array{current: ?string, done: list<string>}
     */
    public function tutorialState(array $flags): array
    {
        $current = null;
        $done = [];
        foreach ((array) ($this->content->tutorial()['steps'] ?? []) as $step) {
            if (in_array((string) $step['doneFlag'], $flags, true)) {
                $done[] = (string) $step['key'];
            } elseif ($current === null) {
                $current = (string) $step['key'];
            }
        }
        return ['current' => $current, 'done' => $done];
    }

    // ---------------------------------------------------------------- Hilfen

    private function mapOrFail(string $key): MapGrid
    {
        return $this->content->map($key) ?? throw new \UnexpectedValueException('Karte fehlt: ' . $key);
    }

    /**
     * @param array{id: int, name: string, school: string, level: int, xp: int, appearance: mixed} $char
     * @param array{map: string, x: float, y: float, dir: string} $pos
     * @return array<string, mixed>
     */
    private function snapshot(array $char, array $pos): array
    {
        $flags = $this->flags($char['id']);
        $map = $this->mapOrFail($pos['map']);
        return [
            'character' => ['id' => $char['id'], 'name' => $char['name'], 'school' => $char['school'], 'level' => $char['level'], 'appearance' => $char['appearance']],
            'map' => ['key' => $map->key, 'name' => $map->name],
            'position' => self::presentPos($pos),
            'flags' => $flags,
            'tutorial' => $this->tutorialState($flags),
            'stats' => CharacterStats::for($char['level'], $char['xp'], $char['school']),
            'gold' => $this->gold($char['id']),
            'discoveries' => $this->discoveryProgress($flags),
            // Nur lesend (fehlende Zeile = idle); eine Kampfoberfläche folgt mit M3.
            'combat' => ['status' => $this->combat->isInCombat($char['id']) ? 'in_combat' : 'idle'],
            // Task 25: ausstehende Siegbelohnung (E1) – der Client holt sie mit seiner nächsten schreibenden Anfrage ab.
            'rewardPending' => CombatRepository::pendingRewardIds($this->db, $char['id']) !== [],
            'spawnCooldowns' => $this->spawnCooldowns($char['id'], $map->key),
            'serverTime' => $this->clock->micro(),
        ];
    }

    /**
     * Laufende Abklingzeiten der Gegner dieser Karte für die Figur (Task 25, Anzeige in der Welt): Spawnname →
     * verbleibende Sekunden (aufgerundet, ≥ 1). Nur lesend; die Prüfung beim Herausfordern bleibt ChallengeRules.
     * @return array<string, int>
     */
    private function spawnCooldowns(int $characterId, string $mapKey): array
    {
        $now = $this->clock->micro();
        $out = [];
        $prefix = $mapKey . ':';
        foreach ($this->db->all('SELECT spawn_key, available_at FROM character_spawn_cooldowns WHERE character_id = ?', [$characterId]) as $r) {
            $key = (string) $r['spawn_key'];
            if (!str_starts_with($key, $prefix)) {
                continue;
            }
            $at = \DateTimeImmutable::createFromFormat('Y-m-d H:i:s.u', (string) $r['available_at'], new \DateTimeZone('UTC'))
                ?: \DateTimeImmutable::createFromFormat('Y-m-d H:i:s', (string) $r['available_at'], new \DateTimeZone('UTC'));
            if ($at === false) {
                continue;
            }
            $left = (float) $at->format('U.u') - $now;
            if ($left > 0) {
                $out[substr($key, strlen($prefix))] = max(1, (int) ceil($left - 1e-9));
            }
        }
        ksort($out);
        return $out;
    }

    /**
     * @param array{map: string, x: float, y: float, dir: string} $pos
     * @return array{map: string, x: float, y: float, dir: string}
     */
    private static function presentPos(array $pos): array
    {
        return ['map' => $pos['map'], 'x' => round($pos['x'], 3), 'y' => round($pos['y'], 3), 'dir' => $pos['dir']];
    }
}
