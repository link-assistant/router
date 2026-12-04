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
    if (/^\s*(?:pub )?(?:async )?fn main\s*\(/m.test(text)) {
      execute('rust-script', ['--package', '--pkg-path', directory, source], { stdio: 'inherit' });
      if (!existsSync(join(directory, 'Cargo.toml'))) throw new Error('rust-script did not generate a manifest');
    } else {
      // The one standalone library utility has no dependency header or main.
      // Analyze the actual library file, without rust-script's main wrapper.
      if (name !== 'rust-paths.rs' || text.includes('```cargo')) {
        throw new Error('Unreviewed Rust script without a main function');
      }
      writeFileSync(join(directory, 'Cargo.toml'),
        '[package]\nname = "router-script-paths-analysis"\nversion = "0.0.0"\nedition = "2021"\n' +
        `\n[lib]\npath = ${JSON.stringify(source)}\n`);
    }
    members.push(member);
  }
  if (!members.length) throw new Error('No Rust script packages discovered');
  // Refuse to publish a partial workspace if any generator failed.
  writeFileSync(workspace, '[workspace]\nresolver = "2"\nmembers = [\n' +
    members.map(member => `  ${JSON.stringify(member)},\n`).join('') + ']\n', { flag: 'wx' });
  return members.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(`Prepared ${prepareRustScriptProjects(process.cwd())} real script projects for Rust CodeQL`);
}
