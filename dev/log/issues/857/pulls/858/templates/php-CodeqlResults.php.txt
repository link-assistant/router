<?php

declare(strict_types=1);

namespace LinkFoundation\Template\Pipeline;

use JsonException;
use RuntimeException;
use stdClass;

final class CodeqlResults
{
    /**
     * Read the raw report from CodeQL before any Code Scanning filters.
     * @return list<string> Reasons the analysis cannot pass.
     */
    public static function problems(string $path): array
    {
        $json = is_file($path) ? @file_get_contents($path) : false;
        if ($json === false || $json === '') {
            throw new RuntimeException('Missing, unreadable or empty CodeQL SARIF report.');
        }

        try {
            $report = json_decode($json, flags: JSON_THROW_ON_ERROR);
        } catch (JsonException $error) {
            throw new RuntimeException('Invalid CodeQL SARIF JSON: ' . $error->getMessage(), previous: $error);
        }

        if (!$report instanceof stdClass || ($report->version ?? null) !== '2.1.0'
            || !\is_array($report->runs ?? null) || $report->runs === []) {
            throw new RuntimeException('Expected CodeQL SARIF 2.1.0 with at least one run.');
        }

        $problems = [];
        foreach ($report->runs as $index => $run) {
            $context = 'Run ' . ($index + 1);
            if (!$run instanceof stdClass || ($run->tool->driver->name ?? null) !== 'CodeQL'
                || !\is_array($run->invocations ?? null) || $run->invocations === []
                || !\is_array($run->results ?? null)) {
                $problems[] = "{$context}: expected a CodeQL run with invocations and a results array.";
                continue;
            }

            foreach ($run->invocations as $position => $invocation) {
                $at = "{$context}, invocation " . ($position + 1);
                if (!$invocation instanceof stdClass) {
                    $problems[] = "{$at}: malformed CodeQL invocation.";
                    continue;
                }

                if (($invocation->executionSuccessful ?? null) !== true) {
                    $problems[] = "{$at}: CodeQL execution did not report success.";
                }

                array_push($problems, ...self::diagnostics($invocation, $at));
            }

            foreach ($run->results as $result) {
                // Every result blocks this gate, including low-severity and suppressed results.
                $rule = self::encode($result->ruleId ?? null);
                $level = self::encode($result->level ?? 'warning');
                $problems[] = "{$context}: unreviewed CodeQL finding {$rule} ({$level})" . self::describe($result);
            }
        }

        return $problems;
    }

    /** @return list<string> */
    private static function diagnostics(stdClass $invocation, string $context): array
    {
        $problems = [];
        foreach (['toolExecutionNotifications', 'toolConfigurationNotifications'] as $field) {
            if (!property_exists($invocation, $field)) {
                continue;
            }
            if (!\is_array($invocation->{$field})) {
                $problems[] = "{$context}: malformed {$field} array.";
                continue;
            }

            foreach ($invocation->{$field} as $notification) {
                if (!$notification instanceof stdClass || !\is_string(self::message($notification))) {
                    $problems[] = "{$context}: malformed CodeQL notification in {$field}.";
                    continue;
                }

                // SARIF defaults an omitted notification level to warning.
                $level = property_exists($notification, 'level') ? $notification->level : 'warning';
                if ($level !== 'note' && $level !== 'none') {
                    $id = self::encode($notification->descriptor->id ?? null);
                    $severity = self::encode($level);
                    $problems[] = "{$context}: CodeQL diagnostic {$id} ({$severity})" . self::describe($notification);
                }
            }
        }

        return $problems;
    }

    private static function describe(mixed $item): string
    {
        $location = $item->locations[0]->physicalLocation ?? null;
        $uri = $location->artifactLocation->uri ?? null;
        $line = $location->region->startLine ?? null;

        return ' at ' . self::encode($uri) . ':' . self::encode($line) . ' ' . self::encode(self::message($item));
    }

    private static function message(mixed $item): mixed
    {
        return $item->message->text ?? $item->message->markdown ?? $item->message->id ?? null;
    }

    private static function encode(mixed $value): string
    {
        // Keep SARIF-supplied values on one log line.
        return json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
    }
}
