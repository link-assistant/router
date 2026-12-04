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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(`Prepared ${prepareRustScriptProjects(process.cwd())} real script projects for Rust CodeQL`);
}
