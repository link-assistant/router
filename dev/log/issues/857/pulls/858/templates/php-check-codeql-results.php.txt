<?php

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

use LinkFoundation\Template\Pipeline\CodeqlResults;

$path = $argv[1] ?? null;
if (($argc ?? 0) !== 2 || $path === null) {
    fwrite(STDERR, "Usage: php scripts/check-codeql-results.php <report.sarif>\n");
    exit(1);
}

try {
    $problems = CodeqlResults::problems($path);
} catch (RuntimeException $error) {
    fwrite(STDERR, $error->getMessage() . "\n");
    exit(1);
}

if ($problems !== []) {
    fwrite(STDERR, implode("\n", $problems) . "\n");
    exit(1);
}

echo "CodeQL SARIF passed the invocation, diagnostic and findings checks.\n";
