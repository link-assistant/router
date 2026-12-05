// Adapted from link-foundation/rust-ai-driven-development-pipeline-template
// 3af758dde8762d0380f3ef5c79344129e3a29939 (Unlicense); source and license in the issue-852 template evidence.
// Analyze/upload success establishes delivery, not the absence of findings.
import { closeSync, lstatSync, openSync, readSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';

const findingKey = (rule, file, fingerprint) => JSON.stringify([rule, file, fingerprint]);

function acceptedFindings(file) {
  if (!file) return new Map();
  const rows = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(rows)) throw new Error('Accepted findings must be an array');
  const entries = new Map();
  for (const row of rows) {
    if (!['ruleId', 'path', 'fingerprint', 'reason', 'evidence'].every(key => typeof row?.[key] === 'string' && row[key].trim()) ||
        !/^[a-f0-9]{64}$/.test(row.sourceSha256) || !Number.isSafeInteger(row.count) || row.count < 1 ||
        path.isAbsolute(row.path) || row.path.split('/').some(part => part === '..') ||
        !row.evidence.startsWith('https://github.com/link-assistant/router/')) {
      throw new Error('Malformed accepted finding');
    }
    const key = findingKey(row.ruleId, row.path, row.fingerprint);
    if (entries.has(key)) throw new Error('Duplicate accepted finding');
    entries.set(key, { ...row, remaining: row.count });
  }
  return entries;
}

function isReviewed(result, accepted, root) {
  const file = result.locations?.[0]?.physicalLocation?.artifactLocation?.uri;
  const row = accepted.get(findingKey(result.ruleId, file, result.partialFingerprints?.primaryLocationLineHash));
  if (!row || row.remaining <= 0) return false;
  // An unrelated edit also invalidates the review: no query-wide or path-wide exemptions.
  const hash = createHash('sha256').update(readFileSync(path.resolve(root, row.path))).digest('hex');
  if (hash !== row.sourceSha256) return false;
  row.remaining -= 1;
  return true;
}

// Keep every untrusted value on one log line, including paths and rule IDs.
const quote = (value) => JSON.stringify(
  // JSON objects can shadow toString/valueOf with non-callable properties.
  // Serialize them directly so malformed fields cannot abort aggregation.
  value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value ?? '?')
);

// The CLI can log path-export errors and still return success with an empty
// SARIF result set. Keep its original interpretation logs as an independent
// fatal input; notification-only review cannot establish complete delivery.
export function checkCodeqlInterpretationLogs(directory) {
  const pending = [directory];
  const files = [];
  while (pending.length) {
    const at = pending.pop();
    const entry = lstatSync(at);
    if (entry.isSymbolicLink()) throw new Error('Unexpected interpretation log symlink');
    if (entry.isDirectory()) {
      for (const name of readdirSync(at)) pending.push(path.join(at, name));
    } else if (entry.isFile() && at.endsWith('.log')) files.push(at);
    else throw new Error(`Unexpected interpretation log entry: ${quote(at)}`);
    if (pending.length + files.length > 128) throw new Error('Too many interpretation log entries');
  }
  if (!files.length) throw new Error('Missing CodeQL interpretation logs');
  let bytes = 0;
  let recognized = 0;
  let problemCount = 0;
  const problems = [];
  // CodeQL's detailed log format is documented by upstream CLI reports, e.g.
  // github/codeql#11878. Require a real interpretation record even on success.
  const record = /^\[\d{4}-\d{2}-\d{2} [^\]\r\n]+\][ \t]+\[([^\]\r\n]*)\][ \t]+/;
  for (const file of files.sort()) {
    const fd = openSync(file, 'r');
    const buffer = Buffer.alloc(65536);
    const decoder = new StringDecoder('utf8');
    let remaining = '';
    let line = 0;
    const inspect = text => {
      line += 1;
      const match = record.exec(text);
      if (match && text.slice(match[0].length).startsWith('database interpret-results>')) recognized += 1;
      // SPAMMIER is the CLI's verbose query-resolution/path-timing level, not
      // an extraction warning (retained 2.27.6 receiving logs use it).
      const levels = ['SPAMMIER', 'SPAMMY', 'TRACE', 'DEBUG', 'DETAILS', 'PROGRESS', 'PROGRESS+', 'PROGRESS++', 'PROGRESS+++', 'INFO'];
      if ((match && !levels.includes(match[1].trim())) ||
          /^(?:\[\d{4}-[^\]]+\][ \t]+)?(?:ERROR|WARNING|WARN): /.test(text) ||
          /^\[\d{4}-[^\]]+\] Exception caught at top level:/.test(text)) {
        problemCount += 1;
        if (problems.length < 20) problems.push(`${quote(path.basename(file))}:${line}: ${quote(text.slice(0, 2048))}`);
      }
    };
    try {
      let size;
      while ((size = readSync(fd, buffer, 0, buffer.length, null)) > 0) {
        bytes += size;
        if (bytes > 128 * 1024 * 1024) throw new Error('Interpretation log byte limit exceeded');
        remaining += decoder.write(buffer.subarray(0, size));
        let newline;
        while ((newline = remaining.indexOf('\n')) >= 0) {
          inspect(remaining.slice(0, newline));
          remaining = remaining.slice(newline + 1);
        }
        if (remaining.length > 1024 * 1024) throw new Error('Interpretation log line limit exceeded');
      }
      remaining += decoder.end();
      if (remaining) inspect(remaining);
    } finally { closeSync(fd); }
  }
  if (problemCount) throw new Error(`${problemCount} CodeQL interpretation problem(s):\n${problems.join('\n')}`);
  if (!recognized) throw new Error('No recognizable CodeQL interpretation records');
  return files.length;
}

// Validate the original all-table decode of the built-in Actions query. A
// selected source/sink without a directed path cannot be faithfully exported.
// This evaluates no new query and never substitutes an accepted finding.
export function checkCodeqlPathResults(file) {
  if (lstatSync(file).isSymbolicLink() || lstatSync(file).size > 16 * 1024 * 1024) {
    throw new Error('Invalid bounded Actions result-table file');
  }
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const edges = data?.edges;
  const selected = data?.['#select'];
  if (!Array.isArray(edges?.columns) || edges.columns.length !== 2 || edges.columns.some(c => c.kind !== 'Entity') ||
      !Array.isArray(selected?.columns) || selected.columns.length !== 8 ||
      ['Entity', 'Entity', 'Entity', 'String', 'Entity', 'String', 'Entity', 'String'].some((kind, i) => selected.columns[i]?.kind !== kind) ||
      !Array.isArray(edges.tuples) || !Array.isArray(selected.tuples) ||
      edges.tuples.length + selected.tuples.length > 100000) throw new Error('Malformed Actions path-result tables');
  const entity = value => value && Number.isSafeInteger(value.id) && value.id >= 0 && typeof value.label === 'string';
  const successors = new Map();
  for (const row of edges.tuples) {
    if (!Array.isArray(row) || row.length !== 2 || !row.every(entity)) throw new Error('Malformed Actions path edge');
    for (const endpoint of row) if (!successors.has(endpoint.id)) successors.set(endpoint.id, new Set());
    successors.get(row[0].id).add(row[1].id);
  }
  let missing = 0;
  // Group by source rather than caching every transitive closure. At most one
  // traversal set exists even when a result has many distinct sources.
  const sinks = new Map();
  for (const row of selected.tuples) {
    if (!Array.isArray(row) || row.length !== 8 || ![0, 1, 2, 4, 6].every(i => entity(row[i])) ||
        ![3, 5, 7].every(i => typeof row[i] === 'string')) throw new Error('Malformed Actions selected path');
    if (!sinks.has(row[1].id)) sinks.set(row[1].id, []);
    sinks.get(row[1].id).push(row[2].id);
  }
  let visits = 0;
  for (const [source, targets] of sinks) {
    const visited = new Set();
    const queue = successors.has(source) ? [source] : [];
    for (let i = 0; i < queue.length; i += 1) {
      const current = queue[i];
      if (visited.has(current)) continue;
      visited.add(current);
      for (const next of successors.get(current)) {
        visits += 1;
        if (visits > 10000000) throw new Error('Actions path-validation work limit exceeded');
        if (!visited.has(next)) queue.push(next);
      }
    }
    missing += targets.filter(target => !visited.has(target)).length;
  }
  if (missing) throw new Error(`${missing} Actions selected result(s) have no exportable source-to-sink path`);
  return selected.tuples.length;
}

function reportsIn(directory, problems) {
  let entries;
  try { entries = readdirSync(directory, { withFileTypes: true }); }
  catch (error) {
    problems.push(`Unreadable SARIF directory: ${quote(directory)}: ${quote(error.message)}`);
    return [];
  }
  return entries.flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) {
      problems.push(`Unexpected SARIF symlink: ${quote(file)}`);
      return [];
    }
    if (entry.isDirectory()) return reportsIn(file, problems);
    return entry.isFile() && entry.name.endsWith('.sarif') ? [file] : [];
  });
}

function describe(item) {
  const location = item.locations?.[0]?.physicalLocation;
  return `${quote(location?.artifactLocation?.uri)}:${quote(location?.region?.startLine)}: ` +
    quote(item.message.text ?? item.message.markdown);
}

function hasMessage(item) {
  return typeof item?.message?.text === 'string' || typeof item?.message?.markdown === 'string';
}

// SARIF defaults an omitted notification level to warning. Even an otherwise
// successful invocation can contain extraction/configuration diagnostics.
function invocationDiagnostics(invocation, context, problems) {
  for (const field of ['toolExecutionNotifications', 'toolConfigurationNotifications']) {
    if (!Object.hasOwn(invocation, field)) continue;
    if (!Array.isArray(invocation[field])) {
      problems.push(`Malformed SARIF notification array: ${context}, ${field}`);
      continue;
    }
    for (const [index, notification] of invocation[field].entries()) {
      if (!hasMessage(notification) ||
          (Object.hasOwn(notification, 'level') && !['error', 'warning', 'note', 'none'].includes(notification.level))) {
        problems.push(`Malformed SARIF notification: ${context}, ${field}, item ${index + 1}`);
        continue;
      }
      const level = notification.level ?? 'warning';
      if (level === 'note' || level === 'none') continue;
      problems.push(`Incomplete CodeQL analysis diagnostic: ${context}, ${field}: ` +
        `${quote(notification.descriptor?.id ?? notification.descriptor?.index)} (${quote(level)}) ${describe(notification)}`);
    }
  }
}

export function checkCodeqlResults(directory, { acceptedFile, root = process.cwd(), interpretationDirectory } = {}) {
  const problems = [];
  if (interpretationDirectory) {
    try { checkCodeqlInterpretationLogs(interpretationDirectory); }
    catch (error) { problems.push(error.message); }
  }
  const accepted = acceptedFindings(acceptedFile);
  const reports = reportsIn(directory, problems).sort();
  if (!reports.length) problems.push(`No SARIF reports in ${quote(directory)}`);
  for (const file of reports) {
    let data;
    try { data = JSON.parse(readFileSync(file, 'utf8')); }
    catch (error) {
      problems.push(`Invalid SARIF report: ${quote(file)}: ${quote(error.message)}`);
      continue;
    }
    if (data?.version !== '2.1.0' || !Array.isArray(data.runs) || !data.runs.length) {
      problems.push(`Invalid SARIF report: ${quote(file)}`);
      continue;
    }
    for (const [index, run] of data.runs.entries()) {
      const context = `${quote(file)}, run ${index + 1}`;
      if (run?.tool?.driver?.name !== 'CodeQL' || !Array.isArray(run.results) ||
          !Array.isArray(run.invocations) || !run.invocations.length) {
        problems.push(`Missing or unsuccessful CodeQL analysis: ${context}`);
      }
      for (const [invocationIndex, invocation] of (Array.isArray(run?.invocations) ? run.invocations : []).entries()) {
        const at = `${context}, invocation ${invocationIndex + 1}`;
        if (invocation?.executionSuccessful !== true) problems.push(`Missing or unsuccessful CodeQL analysis: ${at}`);
        if (invocation && typeof invocation === 'object') invocationDiagnostics(invocation, at, problems);
      }
      for (const [resultIndex, result] of (Array.isArray(run?.results) ? run.results : []).entries()) {
        if (typeof result?.ruleId !== 'string' || !hasMessage(result)) {
          problems.push(`Malformed SARIF result: ${context}, item ${resultIndex + 1}`);
          continue;
        }
        if (result.baselineState === 'absent') continue;
        if (isReviewed(result, accepted, root)) continue;
        problems.push(`Unresolved CodeQL finding: ${context}: ${quote(result.ruleId)} ` +
          `(${quote(result.level ?? 'warning')}) ${describe(result)}`);
      }
    }
  }
  if (problems.length) throw new Error(`${problems.length} CodeQL gate problem(s):\n${problems.join('\n')}`);
  return reports.length;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    console.log(`CodeQL gate: ${checkCodeqlResults(process.argv[2] ?? 'codeql-results', {
      acceptedFile: process.argv[3],
      interpretationDirectory: process.argv[4],
    })} report(s), no unreviewed findings`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
