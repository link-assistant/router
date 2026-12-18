import {randomBytes} from 'node:crypto';
import {link, lstat, mkdir, open, readFile, rename, unlink} from 'node:fs/promises';
import {isAbsolute, join} from 'node:path';

function check(metadata, directory) {
  if (!(directory ? metadata.isDirectory() : metadata.isFile()) ||
      (process.getuid && (metadata.uid !== process.geteuid() || metadata.mode & (directory ? 0o022 : 0o077)))) {
    throw new Error('Unsafe Router secret path or permissions (use a private directory and mode 0600 file)');
  }
}

// Publish a complete key without replacing a concurrent first writer.
export async function userSecret(env, action = 'read') {
  const home = env.HOME || env.USERPROFILE;
  const root = env.XDG_CONFIG_HOME || (home && join(home, '.config'));
  if (!root || !isAbsolute(root)) {
    if (action === 'read') return undefined;
    throw new Error('Set an absolute XDG_CONFIG_HOME or HOME to store the Router secret');
  }
  const dir = join(root, 'link-assistant-router'), path = join(dir, 'secret');
  if (action !== 'read') await mkdir(dir, {recursive:true, mode:0o700});
  try {
    check(await lstat(dir), true);
    check(await lstat(path), false);
    if (action !== 'regenerate') {
      const value = new TextDecoder('utf-8',{fatal:true}).decode(await readFile(path)).replace(/\r?\n$/, '');
      if (!/^[\da-f]{64}$/i.test(value)) throw new Error('Invalid Router secret. Restore the original 64 hexadecimal characters');
      return value;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    if (action === 'read') return undefined;
  }
  const value = randomBytes(32).toString('hex');
  const temp = join(dir, '.secret-' + randomBytes(16).toString('hex'));
  const file = await open(temp, 'wx', 0o600);
  try {
    try {
      await file.writeFile(value + '\n');
      await file.sync();
    } finally { await file.close(); }
    if (action === 'regenerate') await rename(temp, path);
    else await link(temp, path);
    return value;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const winner = await userSecret(env);
    if (!winner) throw error;
    return winner;
  } finally {
    await unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}
