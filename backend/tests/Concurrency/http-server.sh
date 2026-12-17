#!/bin/sh
# HTTP-Testserver für HttpRaceTest (M3-B Task 12) – NUR für Tests, nie in Produktion.
#
# Startet den eingebauten PHP-Server mit PHP_CLI_SERVER_WORKERS=4 (vier echte Arbeitsprozesse, d. h. parallele Anfragen
# mit je eigener Datenbankverbindung) auf einem freien Port gegen die TESTdatenbank aus ARCANTIS_TEST_DB_*.
#
# Aufruf:  http-server.sh <inhaltsverzeichnis> <temp-verzeichnis>
#   - schreibt <temp-verzeichnis>/config.php (Modus 0600; app.env testing, damit X-Arcantis-Test-Seed gilt;
#     Testschlüssel wie DbTestCase, keine echten Geheimnisse) – das Verzeichnis liegt außerhalb des Repositorys und
#     wird vom Aufrufer gelöscht;
#   - gibt als erste Zeile „port=<n>“ auf STDOUT aus;
#   - ersetzt sich dann per exec durch `php -S` (Front Controller public/router.php wie `npm run dev:api`).
# Beenden: Der Aufrufer startet das Skript mit setsid und beendet die ganze Prozessgruppe (Hauptprozess + Arbeiter).
set -eu

content="${1:?Inhaltsverzeichnis fehlt}"
tmp="${2:?Temp-Verzeichnis fehlt}"
: "${ARCANTIS_TEST_DB_HOST:?}" "${ARCANTIS_TEST_DB_NAME:?}" "${ARCANTIS_TEST_DB_USER:?}" "${ARCANTIS_TEST_DB_PASSWORD:?}"

root="$(cd "$(dirname "$0")/../../.." && pwd)"
php="${PHP_BINARY:-php}"

umask 077
ARCANTIS_HTTP_CONTENT="$content" "$php" -r '
    $cfg = [
        "app" => ["env" => "testing", "key" => base64_encode(str_repeat("k", 32)), "allowed_origins" => ["http://arcantis.test"]],
        "session" => ["secure" => false],
        "db" => ["host" => getenv("ARCANTIS_TEST_DB_HOST"), "name" => getenv("ARCANTIS_TEST_DB_NAME"),
                 "user" => getenv("ARCANTIS_TEST_DB_USER"), "password" => getenv("ARCANTIS_TEST_DB_PASSWORD")],
        "paths" => ["content" => getenv("ARCANTIS_HTTP_CONTENT")],
    ];
    file_put_contents($argv[1], "<?php\nreturn " . var_export($cfg, true) . ";\n");
' "$tmp/config.php"

# Freien Port vom Betriebssystem holen (Port 0 binden, Nummer lesen, wieder freigeben).
port="$("$php" -r '$s = stream_socket_server("tcp://127.0.0.1:0"); $n = stream_socket_get_name($s, false); fclose($s); echo substr($n, strrpos($n, ":") + 1);')"
echo "port=$port"

export ARCANTIS_CONFIG="$tmp/config.php"
export PHP_CLI_SERVER_WORKERS=4
exec "$php" -S "127.0.0.1:$port" -t "$root/public" "$root/public/router.php"
