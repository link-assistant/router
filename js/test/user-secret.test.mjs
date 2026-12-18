import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, stat, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {loadConfig} from '../src/config.mjs';
import {userSecret} from '../src/user-secret.mjs';

test('local serve publishes one private key and respects explicit overrides', async t => {
  const root = await mkdtemp(join(tmpdir(), 'router-key-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  const env = {XDG_CONFIG_HOME:root}, path = join(root,'link-assistant-router','secret');
  const serve = async overrides => (await loadConfig({env:{...env,...overrides},secretMode:'generate'})).token_secret;
  assert.equal(await serve({TOKEN_SECRET:'explicit'}),'explicit');
  await assert.rejects(serve({TOKEN_SECRET_FILE:path}));
  assert.equal(await userSecret(env),undefined);
  const keys = await Promise.all([serve(),serve(),serve()]);
  assert.equal(new Set(keys).size,1);
  assert.match(keys[0],/^[0-9a-f]{64}$/);
  if (process.platform !== 'win32') assert.equal((await stat(path)).mode & 0o777,0o600);
  assert.equal(await userSecret(env),keys[0]);
  assert.notEqual(await userSecret(env,'regenerate'),keys[0]);
  await writeFile(path,'broken');
  await assert.rejects(serve(),/Invalid Router secret/);
});
