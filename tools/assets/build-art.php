<?php

declare(strict_types=1);

/**
 * Wandelt die kuratierten Quellbilder aus assets-src/ai in optimierte WebP-Varianten
 * für den Client (client/public/art). Aufruf: php tools/assets/build-art.php [Quellordner]
 * Ohne Argument: assets-src/ai. Mit Argument z. B. tools/assets/raw/portraits (Lehrer-Porträts,
 * Rohbilder gitignored – nur die WebP-Ausgabe liegt im Repository).
 * Breiten je Bild: Hintergründe 1600/960, Porträts 512/256, Karten 512/256.
 */

$root = dirname(__DIR__, 2);
$src = isset($argv[1]) ? rtrim((string) realpath($argv[1]), '/') : $root . '/assets-src/ai';
if ($src === '' || !is_dir($src)) {
    fwrite(STDERR, "Quellordner fehlt\n");
    exit(1);
}
$out = $root . '/client/public/art';
@mkdir($out, 0755, true);

$variants = [
    'title-' => [1600, 960],
    'loading-' => [1600, 960],
    'portrait-' => [512, 256],
    'card-' => [512, 256],
];

foreach (glob($src . '/*.png') ?: [] as $file) {
    $name = basename($file, '.png');
    $widths = [1024];
    foreach ($variants as $prefix => $w) {
        if (str_starts_with($name, $prefix)) {
            $widths = $w;
        }
    }
    $img = imagecreatefrompng($file);
    if ($img === false) {
        fwrite(STDERR, "Kann {$file} nicht lesen\n");
        continue;
    }
    foreach ($widths as $width) {
        $height = (int) round(imagesy($img) * $width / imagesx($img));
        $scaled = imagescale($img, $width, $height, IMG_BICUBIC);
        $target = sprintf('%s/%s-%d.webp', $out, $name, $width);
        imagewebp($scaled, $target, 80);
        printf("%-48s %6.1f KB\n", basename($target), filesize($target) / 1024);
    }
}
