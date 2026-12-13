#!/bin/sh
# Lädt die Entwicklungswerkzeuge als PHAR (keine Laufzeitabhängigkeit, nicht im Repo).
set -e
cd "$(dirname "$0")"
curl -fsSL -o phpunit.phar https://phar.phpunit.de/phpunit-11.phar
curl -fsSL -o phpstan.phar https://github.com/phpstan/phpstan/releases/latest/download/phpstan.phar
php phpunit.phar --version
php phpstan.phar --version
