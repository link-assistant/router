import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function formatCompilerCacheStats({ effective_cache_mode, stats }) {
  // The pinned client returns empty counters if it cannot reach the server.
  if (effective_cache_mode === null) return undefined;
  const total = counter => Object.values(counter.counts).reduce((sum, count) => sum + count, 0);
  const hits = total(stats.cache_hits);
  const misses = total(stats.cache_misses);
  const requestErrors = total(stats.cache_errors);
  const { cache_read_errors: readErrors, cache_write_errors: writeErrors } = stats;
  const counts = [hits, misses, requestErrors, readErrors, writeErrors];
  if (!counts.every(count => Number.isSafeInteger(count) && count >= 0)) {
    throw new Error('Invalid compiler cache counters');
  }
  const requests = hits + misses + requestErrors;
  const rate = requests ? Math.round(100 * hits / requests) : 0;
  return `${rate}% hits (${hits} hits, ${misses} misses), ${requestErrors} request errors, ` +
    `${readErrors} read errors, ${writeErrors} write errors`;
}

function main() {
  try {
    // The setup action puts the platform's executable on PATH.
    const raw = execFileSync('sccache', ['--show-stats', '--stats-format=json'], {
      encoding: 'utf8',
      maxBuffer: 1024 * 1024,
      timeout: 10_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stats = JSON.parse(raw);
    const summary = formatCompilerCacheStats(stats);
    if (summary === undefined) {
      console.log('::warning title=sccache stats::Compiler cache counters are unavailable because no sccache server responded');
      return;
    }
    console.log(`::notice title=sccache stats::${summary}`);
    console.log(`Compiler requests: ${stats.stats.compile_requests}`);
    for (const level of stats.stats.multi_level ?? []) {
      console.log(`${level.name}: ${level.hits} hits, ${level.writes} writes, ${level.write_failures} write errors`);
    }
    if (process.env.GITHUB_STEP_SUMMARY) {
      const details = `<details><summary>Full JSON statistics</summary>\n\n\`\`\`json\n${JSON.stringify(stats, null, 2)}\n\`\`\`\n\n</details>\n`;
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## sccache statistics\n\n${summary}\n\n${details}`);
    }
  } catch {
    console.log('::warning title=sccache stats::Could not report compiler cache statistics');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
