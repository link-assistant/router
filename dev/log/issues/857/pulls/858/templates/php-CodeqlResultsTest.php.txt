<?php

declare(strict_types=1);

namespace LinkFoundation\Template\Tests\Pipeline;

use LinkFoundation\Template\Pipeline\Process;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class CodeqlResultsTest extends TestCase
{
    #[DataProvider('reports')]
    public function testGateChecksTheReportThatTheWorkflowPassesToTheCli(?string $contents, ?string $problem): void
    {
        $path = tempnam(sys_get_temp_dir(), 'codeql-');
        self::assertIsString($path);

        try {
            if ($contents === null) {
                unlink($path);
            } else {
                file_put_contents($path, $contents);
            }

            $result = Process::run([\PHP_BINARY, \dirname(__DIR__, 2) . '/scripts/check-codeql-results.php', $path]);
            if ($problem === null) {
                self::assertSame(0, $result->exitCode, $result->stderr);
                self::assertStringContainsString('SARIF passed', $result->stdout);
            } else {
                self::assertSame(1, $result->exitCode, $result->stdout . $result->stderr);
                self::assertStringContainsString($problem, $result->stderr);
            }
        } finally {
            if (is_file($path)) {
                unlink($path);
            }
        }
    }

    /** @return iterable<string, array{?string, ?string}> */
    public static function reports(): iterable
    {
        $invocation = ['executionSuccessful' => true];
        $run = [
            'tool' => ['driver' => ['name' => 'CodeQL']],
            'invocations' => [$invocation],
            'results' => [],
        ];
        $report = ['version' => '2.1.0', 'runs' => [$run]];

        yield 'valid empty findings' => [self::json($report), null];
        yield 'missing file' => [null, 'Missing, unreadable or empty'];
        yield 'empty file' => ['', 'Missing, unreadable or empty'];
        yield 'malformed JSON' => ['{"runs":', 'Invalid CodeQL SARIF JSON'];
        yield 'non-object root' => ['null', 'Expected CodeQL SARIF 2.1.0'];
        yield 'wrong SARIF version' => [self::json(['version' => '2.0.0'] + $report), 'Expected CodeQL SARIF 2.1.0'];
        yield 'no runs' => [self::json(['runs' => []] + $report), 'at least one run'];
        yield 'runs object' => [self::json(['runs' => (object) [$run]] + $report), 'at least one run'];
        yield 'foreign scanner' => [
            self::json(['runs' => [['tool' => ['driver' => ['name' => 'Other']]] + $run]] + $report),
            'expected a CodeQL run',
        ];
        yield 'missing results' => [
            self::json(['runs' => [array_diff_key($run, ['results' => true])]] + $report),
            'expected a CodeQL run',
        ];
        yield 'results object' => [
            self::json(['runs' => [['results' => (object) []] + $run]] + $report),
            'expected a CodeQL run',
        ];
        yield 'missing invocations' => [
            self::json(['runs' => [array_diff_key($run, ['invocations' => true])]] + $report),
            'expected a CodeQL run',
        ];
        yield 'no invocations' => [
            self::json(['runs' => [['invocations' => []] + $run]] + $report),
            'expected a CodeQL run',
        ];
        yield 'missing success flag in second run' => [
            self::json(['runs' => [$run, ['invocations' => [(object) []]] + $run]] + $report),
            'Run 2, invocation 1: CodeQL execution did not report success',
        ];
        yield 'failed invocation despite otherwise clean scan' => [
            self::json(['runs' => [['invocations' => [$invocation, ['executionSuccessful' => false]]] + $run]] + $report),
            'invocation 2: CodeQL execution did not report success',
        ];
        yield 'malformed informational notification' => [
            self::json(['runs' => [['invocations' => [[
                'toolExecutionNotifications' => [['level' => 'note', 'message' => (object) []]],
            ] + $invocation]] + $run]] + $report),
            'malformed CodeQL notification',
        ];

        foreach (['toolExecutionNotifications', 'toolConfigurationNotifications'] as $field) {
            yield "{$field} wrong shape" => [
                self::json(['runs' => [['invocations' => [[$field => null] + $invocation]] + $run]] + $report),
                "malformed {$field} array",
            ];
            foreach (['error', 'warning', 'note', 'none', 'omitted', 'invalid'] as $level) {
                $notification = ['message' => ['text' => 'Extractor message'], 'descriptor' => ['id' => 'extractor']];
                if ($level !== 'omitted') {
                    $notification['level'] = $level;
                }
                yield "{$field} {$level}" => [
                    self::json(['runs' => [['invocations' => [[$field => [$notification]] + $invocation]] + $run]] + $report),
                    \in_array($level, ['note', 'none'], true) ? null : 'CodeQL diagnostic "extractor"',
                ];
            }
        }

        foreach (['error', 'warning', 'note', 'none', 'omitted'] as $level) {
            $result = [
                'ruleId' => 'actions/example',
                'message' => ['text' => 'Test finding'],
                'locations' => [['physicalLocation' => [
                    'artifactLocation' => ['uri' => '.github/workflows/test.yml'],
                    'region' => ['startLine' => 12],
                ]]],
            ];
            if ($level !== 'omitted') {
                $result['level'] = $level;
            }
            yield "finding at {$level} level" => [
                self::json(['runs' => [$run, ['results' => [$result]] + $run]] + $report),
                'at ".github/workflows/test.yml":12 "Test finding"',
            ];
        }
    }

    /** @param array<string, mixed> $report */
    private static function json(array $report): string
    {
        return json_encode($report, JSON_THROW_ON_ERROR);
    }
}
