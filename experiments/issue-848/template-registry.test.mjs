import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';

// Exercise the exact proposed helper closure and independent mocked cases in
// CI. This does not substitute for each template's complete receiving checks.
for (const language of ['js', 'rust', 'python']) {
  test(`${language} template registry regression source runs from its retained bundle`, { timeout: 65_000 }, () => {
    const root = new URL(`../../docs/ci-cd/template-drafts/${language}/`, import.meta.url);
    const manifest = JSON.parse(fs.readFileSync(new URL('manifest.json', root), 'utf8'));
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), `registry-${language}-`));
    try {
      for (const { path: name } of manifest.files) {
        const destination = path.resolve(directory, name);
        assert.ok(destination.startsWith(`${directory}${path.sep}`), name);
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.writeFileSync(destination, gunzipSync(fs.readFileSync(new URL(`after/${name}.gz`, root))));
      }
      const cases = manifest.files.map(record => record.path)
        .filter(name => name.startsWith('experiments/issue-848/') && name.endsWith('.test.mjs'));
      assert.ok(cases.length >= 2, 'Include Docker and the language registry cases');
      const result = spawnSync(process.execPath, ['--test', ...cases], {
        cwd: directory, encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024,
      });
      assert.ifError(result.error);
      assert.equal(result.signal, null, result.stderr);
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
}
