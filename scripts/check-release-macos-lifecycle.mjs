import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const clients = ['codex', 'claude', 'opencode', 'qwen', 'agent'];
const probeReceipt = 'OpenCode fixture reached the forwarded Router';

function clientStatus(output, client) {
  try {
    return JSON.parse(output.slice(output.indexOf('{'))).configured;
  } catch {
    throw new Error(`${client} show returned invalid status JSON`);
  }
}

function verify(packageDir, url, token) {
  const root = mkdtempSync(join(tmpdir(), 'router-release-lifecycle-'));
  try {
    const bin = join(root, 'bin');
    mkdirSync(bin);
    const probe = join(bin, 'release-lifecycle-probe.mjs');
    copyFileSync(new URL('./release-lifecycle-probe.mjs', import.meta.url), probe);
    chmodSync(probe, 0o700);
    symlinkSync(probe, join(bin, 'opencode'));
    symlinkSync(process.execPath, join(bin, 'node'));

    for (const client of clients) {
      const home = join(root, client);
      mkdirSync(home);
      // Only our probe and its interpreter are discoverable. No installed
      // vendor client can read the runner's login Keychain or configuration.
      const env = {
        PATH: bin, HOME: home, TMPDIR: home, CI: '1', NO_COLOR: '1',
        DATA_DIR: join(home, 'router-data'), STORAGE_POLICY: 'text',
        TOKEN_SECRET: 'router-release-local-config-fixture', ROUTER_LIFECYCLE_ORIGIN: url,
      };
      const run = (binary, args, phase, { input, timeout = 60_000, revoke = false } = {}) => {
        const { status, signal, error, stdout, stderr } = spawnSync(join(packageDir, binary), args, {
          cwd: home, env: revoke ? { ...env, LINK_ASSISTANT_ROUTER_TOKEN: token } : env,
          input, encoding: 'utf8', timeout, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024,
        });
        if (stdout?.includes(token) || stderr?.includes(token)) {
          throw new Error(`${client} ${phase} printed the release credential`);
        }
        if (error || status !== 0) {
          throw new Error(`${client} ${phase} failed (${error?.code ?? signal ?? status})`);
        }
        return stdout;
      };
      const router = (phase, args = [], options) =>
        run('router', ['clients', '--home', home, phase, client, ...args], phase, options);
      const input = `${token}\n`;
      router('setup', ['--token-stdin', '--server', url, '--management-server', url, '--ttl-hours', '1'], { input });
      let failure;
      try {
        if (clientStatus(router('show'), client) !== true) throw new Error(`${client} setup did not persist`);
        router('doctor');
        if (client === 'opencode') {
          const result = run('with-router', [
            '--server', url, '--token-stdin', '--isolated-config', '--non-interactive', '--pick-model',
            '--run-ttl-hours', '1', '--fixed-run-ttl', client, 'Verify release connectivity',
          ], 'launch', { input, timeout: 120_000 });
          if (!result.split('\n').includes(probeReceipt)) throw new Error('OpenCode fixture did not report a successful request');
        }
      } catch (error) {
        failure = error;
      }
      try {
        // The remove command authorizes revocation through its environment.
        // This is the only child that receives the management token there.
        if (!router('remove', [], { revoke: true }).includes('revoked managed token ')) {
          throw new Error(`${client} removal did not revoke the managed credential`);
        }
        if (clientStatus(router('show'), client) !== false ||
            existsSync(join(home, '.config', 'link-assistant-router', 'clients', `${client}.env`))) {
          throw new Error(`${client} removal left managed client state`);
        }
      } catch (error) {
        if (failure) throw new Error(`${failure.message}. Cleanup also failed: ${error.message}`);
        throw error;
      }
      if (failure) throw failure;
      console.log(`${client} setup, doctor and removal succeeded${client === 'opencode' ? '; launch probe succeeded' : ''}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

try {
  const packageDir = process.argv[2];
  const url = process.env.ROUTER_HOST_CLI_URL;
  const token = process.env.ROUTER_HOST_CLI_TOKEN?.trim();
  const port = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/.exec(url ?? '')?.[1];
  if (!packageDir || !port || Number(port) > 65535 || !token || /[\r\n]/.test(token)) {
    throw new Error('Specify the extracted Router directory, forwarded loopback URL and ROUTER_HOST_CLI_TOKEN');
  }
  verify(resolve(packageDir), url, token);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
