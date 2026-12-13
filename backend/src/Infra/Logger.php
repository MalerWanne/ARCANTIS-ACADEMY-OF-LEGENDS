<?php

declare(strict_types=1);

namespace Arcantis\Infra;

/** Tägliche Logdateien in storage/logs, ältere Dateien räumt cron:run ab. */
final class Logger
{
    public function __construct(private readonly string $dir)
    {
    }

    /** @param array<string, mixed> $context */
    public function log(string $level, string $message, array $context = []): void
    {
        if (!is_dir($this->dir)) {
            @mkdir($this->dir, 0750, true);
        }
        $line = json_encode([
            't' => gmdate('Y-m-d\TH:i:s\Z'),
            'level' => $level,
            'msg' => $message,
            'ctx' => $context,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PARTIAL_OUTPUT_ON_ERROR);
        @file_put_contents($this->dir . '/app-' . gmdate('Y-m-d') . '.log', $line . "\n", FILE_APPEND | LOCK_EX);
    }

    /** @param array<string, mixed> $context */
    public function error(string $message, array $context = []): void
    {
        $this->log('error', $message, $context);
    }

    /** @param array<string, mixed> $context */
    public function info(string $message, array $context = []): void
    {
        $this->log('info', $message, $context);
    }

    public function prune(int $keepDays): int
    {
        $removed = 0;
        foreach (glob($this->dir . '/app-*.log') ?: [] as $file) {
            if (filemtime($file) < time() - $keepDays * 86400) {
                @unlink($file) && $removed++;
            }
        }
        return $removed;
    }
}
