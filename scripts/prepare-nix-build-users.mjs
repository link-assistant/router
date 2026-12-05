import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Match the pinned install-nix-action's two builders per reported CPU. Use
// Nix's supported UID override rather than changing the host's login policy.
export function selectBuildUserRange(loginDefinitions, passwd, cpuCount) {
  const settings = new Map();
  for (const raw of loginDefinitions.split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const [key, value] = line.split(/\s+/);
    if (!['SYS_UID_MIN', 'SYS_UID_MAX', 'UID_MIN'].includes(key)) continue;
    if (settings.has(key) || !/^\d+$/.test(value)) throw new Error('Ambiguous system UID policy');
    settings.set(key, Number(value));
  }
  const minimum = settings.get('SYS_UID_MIN') ?? 101;
  const maximum = settings.get('SYS_UID_MAX') ?? 999;
  const userMinimum = settings.get('UID_MIN') ?? 1000;
  const count = cpuCount * 2;
  if (![minimum, maximum, userMinimum, cpuCount, count].every(Number.isSafeInteger) ||
      minimum < 1 || maximum < minimum || maximum >= userMinimum ||
      count < 2 || count > maximum - minimum + 1) throw new Error('Unsafe or insufficient system UID range');
  const occupied = new Set();
  for (const line of passwd.trim().split('\n')) {
    const fields = line.split(':');
    if (fields.length !== 7 || !/^\d+$/.test(fields[2]) || !Number.isSafeInteger(Number(fields[2]))) {
      throw new Error('Incomplete account inventory');
    }
    if (/^nixbld\d+$/.test(fields[0])) throw new Error('Nix build users already exist');
    occupied.add(Number(fields[2]));
  }
  for (let first = minimum; first <= maximum - count + 1; first++) {
    if (Array.from({ length: count }, (_, index) => first + index).every(uid => !occupied.has(uid))) {
      return { first, count, last: first + count - 1 };
    }
  }
  throw new Error('No unused contiguous system UID range for Nix');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.platform !== 'linux' || process.env.GITHUB_ACTIONS !== 'true' || !process.env.GITHUB_ENV) {
    throw new Error('Nix build-user preparation is Linux CI-only');
  }
  if (process.env.NIX_FIRST_BUILD_UID !== undefined) throw new Error('Explicit Nix UID policy already set');
  const range = selectBuildUserRange(readFileSync('/etc/login.defs', 'utf8'),
    execFileSync('getent', ['passwd'], { encoding: 'utf8', maxBuffer: 1024 * 1024 }), cpus().length);
  appendFileSync(process.env.GITHUB_ENV, `NIX_FIRST_BUILD_UID=${range.first}\n`);
  console.log(`Selected Nix build-user UIDs ${range.first}..${range.last} within the existing system policy`);
}
