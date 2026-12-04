import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// CI only, after the same-SHA JavaScript gate. Let the installed, lock-audited
// rust-script 0.36.0 generate its real manifests, including original imports,
// target-specific dependencies and absolute paths. --package does not build
// or execute the scripts. A workspace lets CodeQL discover those packages from
// the original source paths rather than analyzing untyped standalone files.
export function prepareRustScriptProjects(root, execute = execFileSync) {
  const scripts = join(resolve(root), 'scripts');
  const workspace = join(scripts, 'Cargo.toml');
  const packages = join(scripts, '.router-codeql-manifests');
  if (existsSync(workspace) || existsSync(packages)) {
    throw new Error('Refusing to overwrite an existing script workspace');
  }
  const sources = readdirSync(scripts).filter(name => name.endsWith('.rs')).sort();
  const members = [];
  for (const name of sources) {
    const source = join(scripts, name);
    if (!lstatSync(source).isFile()) throw new Error('Expected ordinary Rust script source');
    const text = readFileSync(source, 'utf8');
    // Shared modules are reached through their actual callers, with the
    // callers' dependency bindings. They are never invented binary targets.
    if (!text.startsWith('#!/usr/bin/env rust-script\n')) continue;
    const member = `.router-codeql-manifests/${name.slice(0, -3)}`;
    const directory = join(scripts, member);
    mkdirSync(directory, { recursive: true });
    if (!/^\s*(?:pub )?(?:async )?fn main\s*\(/m.test(text)) {
      throw new Error('Unreviewed Rust script without a main function');
    }
    execute('rust-script', ['--package', '--pkg-path', directory, source], { stdio: 'inherit' });
    const manifest = join(directory, 'Cargo.toml');
    if (!existsSync(manifest)) throw new Error('rust-script did not generate a manifest');
    // rust-script's pinned generator supplies this default to each standalone
    // package. Cargo profiles belong to the workspace root after joining them.
    // Move only that reviewed default; refuse custom profiles rather than
    // silently discard overrides or emit ignored-member-profile warnings.
    const generated = readFileSync(manifest, 'utf8');
    const profile = /^\[profile\.release\]\n([\s\S]*?)(?=^\[|(?![\s\S]))/gm;
    const profiles = [...generated.matchAll(profile)];
    if (profiles.length !== 1 || profiles[0][1].trim() !== 'strip = true') {
      throw new Error('Unreviewed Rust script profile');
    }
    const memberManifest = generated.replace(profile, '');
    if (/^\[profile[.\]]/m.test(memberManifest)) throw new Error('Unreviewed Rust script profile');
    writeFileSync(manifest, memberManifest);
    members.push(member);
  }
  if (!members.length) throw new Error('No Rust script packages discovered');
  // Refuse to publish a partial workspace if any generator failed.
  writeFileSync(workspace, '[workspace]\nresolver = "2"\nmembers = [\n' +
    members.map(member => `  ${JSON.stringify(member)},\n`).join('') + ']\n\n[profile.release]\nstrip = true\n', { flag: 'wx' });
  return members.length;
}

// Original standalone reproductions have real binary or test entry points and
// dependencies documented by their original compiler commands. Expose those
// exact sources, with the current production dependency declarations; never
// invent a main, replace a module, or exclude active experiments from analysis.
export const experimentTargets = [
  ['default_row_subsequence.rs', 'bin', []],
  ['issue-35/test_read.rs', 'lib', []],
  ['issue-689/port_defaults.rs', 'bin', ['clap']],
  ['issue-697/preflight_unit_tests.rs', 'test', ['link-assistant-router', 'tempfile']],
  ['issue-697/reproduce_executable_busy.rs', 'bin', ['link-assistant-router', 'tempfile']],
  ['issue-718/sink_tests.rs', 'test', ['link-assistant-router', 'fs2', 'tracing-subscriber', 'url', 'tempfile']],
  ['issue-725/catalog-contract-reproduction.rs', 'bin', ['link-assistant-router', 'axum', 'serde_json']],
  ['issue-725/summary-reproduction.rs', 'bin', ['link-assistant-router', 'serde_json']],
  ['issue-725/signed-zero-reproduction.rs', 'bin', ['link-assistant-router']],
];

export function prepareExperimentProjects(root, execute = execFileSync) {
  root = resolve(root);
  const experiments = join(root, 'experiments');
  const workspace = join(experiments, 'Cargo.toml');
  const packages = join(experiments, '.router-codeql-manifests');
  if (existsSync(workspace) || existsSync(packages)) throw new Error('Refusing to overwrite an experiment workspace');
  const productionManifest = readFileSync(join(root, 'rust', 'Cargo.toml'), 'utf8');
  const sections = productionManifest.split(/^\[dependencies\]\s*$/m);
  if (sections.length !== 2) throw new Error('Expected one production dependency table');
  const dependencies = sections[1].split(/^\[/m)[0];
  const dependency = name => {
    if (name === 'link-assistant-router') return `${name} = { path = ${JSON.stringify(join(root, 'rust'))} }`;
    const lines = dependencies.split('\n').filter(line => line.startsWith(`${name} = `));
    if (lines.length !== 1) throw new Error(`Missing or ambiguous production dependency: ${name}`);
    return lines[0];
  };
  const members = [];
  for (const [file, kind, names] of experimentTargets) {
    const source = join(experiments, file);
    if (!lstatSync(source).isFile()) throw new Error('Expected an ordinary original experiment');
    const text = readFileSync(source, 'utf8');
    if (kind === 'bin' && !/^fn main\s*\(/m.test(text)) throw new Error('Original experiment has no main');
    const name = file.slice(0, -3).replaceAll('/', '-');
    const member = `.router-codeql-manifests/${name}`;
    const directory = join(experiments, member);
    mkdirSync(directory, { recursive: true });
    const target = kind === 'lib' ? `[lib]\npath = ${JSON.stringify(source)}\n` :
      `[[${kind}]]\nname = "original"\npath = ${JSON.stringify(source)}\n`;
    writeFileSync(join(directory, 'Cargo.toml'), `[package]\nname = "router-codeql-${name}"\nversion = "0.0.0"\nedition = "2024"\npublish = false\nautobins = false\nautotests = false\n\n${target}\n[dependencies]\n${names.map(dependency).join('\n')}\n`, { flag: 'wx' });
    members.push(member);
  }
  for (const file of ['issue-703/shard-unit-tests.rs', 'issue-709/sweep-fixture-race.rs', 'issue-709/sweep-regression.rs']) {
    const source = join(experiments, file);
    if (!lstatSync(source).isFile() || !readFileSync(source, 'utf8').startsWith('#!/usr/bin/env rust-script\n')) {
      throw new Error('Expected the original executable rust-script experiment');
    }
    const member = `.router-codeql-manifests/${file.slice(0, -3).replaceAll('/', '-')}`;
    const directory = join(experiments, member);
    mkdirSync(directory, { recursive: true });
    execute('rust-script', ['--package', '--pkg-path', directory, source], { stdio: 'inherit' });
    const manifest = join(directory, 'Cargo.toml');
    const generated = readFileSync(manifest, 'utf8');
    const profile = /^\[profile\.release\]\n([\s\S]*?)(?=^\[|(?![\s\S]))/gm;
    const profiles = [...generated.matchAll(profile)];
    if (profiles.length !== 1 || profiles[0][1].trim() !== 'strip = true') throw new Error('Unreviewed Rust script profile');
    const joined = generated.replace(profile, '');
    if (/^\[profile[.\]]/m.test(joined)) throw new Error('Unreviewed Rust script profile');
    writeFileSync(manifest, joined);
    members.push(member);
  }
  writeFileSync(workspace, '[workspace]\nresolver = "3"\nmembers = [\n' +
    members.map(member => `  ${JSON.stringify(member)},\n`).join('') + ']\n\n[profile.release]\nstrip = true\n', { flag: 'wx' });
  return members.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(`Prepared ${prepareRustScriptProjects(process.cwd())} real script projects for Rust CodeQL`);
  console.log(`Prepared ${prepareExperimentProjects(process.cwd())} original experiment projects for Rust CodeQL`);
}
