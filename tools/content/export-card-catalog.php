<?php

declare(strict_types=1);

/**
 * Schreibt client/src/battle/dev/cardCatalog.json: die Kartendefinitionen aller Zauber aus content/spells, gebaut mit
 * derselben Funktion, die `CombatView.cards` füllt (CombatView::cardDef). Nur für die Entwickler-Übersicht aller Karten
 * (client/cards.html); das Spiel selbst liest Karten ausschließlich aus der Serverantwort.
 * Prüfung auf Gleichstand: backend/tests/Unit/Combat/CardCatalogTest.php.
 * Aufruf: php tools/content/export-card-catalog.php
 */

require dirname(__DIR__, 2) . '/backend/bootstrap.php';

use Arcantis\Domain\Combat\CombatView;

if (PHP_SAPI !== 'cli') {
    exit(1);
}
$file = ARCANTIS_ROOT . '/client/src/battle/dev/cardCatalog.json';
file_put_contents($file, CombatView::cardCatalogJson(ARCANTIS_ROOT));
echo 'geschrieben: ' . substr($file, strlen(ARCANTIS_ROOT) + 1) . "\n";
