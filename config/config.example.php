<?php

// Vorlage. Die echte config/config.php erzeugt "php backend/bin/arcantis install".
// Niemals echte Zugangsdaten in das Repository einchecken.
return [
    'app' => [
        'env' => 'production',            // production | development | testing
        'key' => 'BASE64_32_BYTE_KEY',    // vom Installer erzeugt
        'url' => 'https://example.org',
        'allowed_origins' => ['https://example.org'],
    ],
    'db' => [
        'host' => 'localhost',
        'port' => 3306,
        'name' => 'arcantis',
        'user' => 'arcantis',
        'password' => '',
    ],
    'session' => [
        'secure' => true,                 // false nur in lokaler Entwicklung ohne HTTPS
    ],
    'mail' => [
        'smtp_host' => '',
        'smtp_port' => 587,
        'smtp_user' => '',
        'smtp_password' => '',
        'from' => 'noreply@example.org',
    ],
    'paths' => [
        // optional (Ruling 32): abweichender Inhaltsordner; Standard ist <Repo>/content. DeckBuilder::defaultContent, Console und CharacterService ignorieren den Schlüssel (siehe KNOWN_ISSUES).
        // 'content' => '/pfad/zu/inhalten',
    ],
    'combat' => [
        'allowTestSeed' => false,         // nur Test/Entwicklung: Kopf X-Arcantis-Test-Seed übernehmen; in Produktion false lassen
    ],
    'discord' => [
        'webhooks' => [],                 // kanal => URL, nur serverseitig
    ],
];
