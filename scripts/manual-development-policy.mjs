// Temporary manual translation policy requested by the maintainer:
// https://github.com/link-assistant/router/pull/785#issuecomment-6864697228
// These checks never grant strict parity. Once every active stage passes for
// the same SHA, Rust CI may verify the manually maintained router; Rust
// failures remain fatal. Local Rust tools stay forbidden (AGENTS.md).
export const MANUAL_WORKFLOW = 'javascript-manual-development.yml';
export const RUST_BLOCK = "needs.javascript.outputs.rust_allowed == 'true' && (";
export const MANUAL_STAGES = Object.freeze([
  ['lint', [
    'node scripts/sync-rust-assets.mjs --check',
    'node scripts/lint-js-first.mjs',
    'node --test scripts/test/manual-development.test.mjs',
    'node scripts/check-manual-development-workflows.mjs',
    'node --test tools/translation/test/matrix-trace-writer.test.mjs',
    'bun test tools/translation/test/matrix-trace-writer.test.mjs',
  ]],
  ['node-tests', ['npm run native:test --prefix js']],
  ['bun-tests', ['npm run native:test:bun --prefix js']],
  ['typescript', [
    'node scripts/run-node-tests.mjs --outer-timeout-ms=180000 scripts/test/node-case-deadlines.test.mjs',
    'npm run typecheck --prefix js',
    'npm run native:typecheck --prefix js',
    'node scripts/check-native-typescript.mjs',
    'node js/node_modules/typescript/bin/tsc -p tools/translation/tsconfig.json',
    'node scripts/build-js-first-ui.mjs',
  ]],
].map(([id, commands]) => Object.freeze([id, Object.freeze(commands)])));

// Lint commands whose files arrived with this lane (pull request #785). They
// always run on the caller's own commit. A caller may also check another commit
// (Benchmarks checks its immutable base): there they run when that commit has
// the file, because a commit from before the lane cannot carry them. The
// workflows in effect are the caller's, which its own commit already audits.
export const LANE_FILES = Object.freeze({
  'node --test scripts/test/manual-development.test.mjs': 'scripts/test/manual-development.test.mjs',
  'node scripts/check-manual-development-workflows.mjs': 'scripts/check-manual-development-workflows.mjs',
  'node --test tools/translation/test/matrix-trace-writer.test.mjs': 'tools/translation/test/matrix-trace-writer.test.mjs',
  'bun test tools/translation/test/matrix-trace-writer.test.mjs': 'tools/translation/test/matrix-trace-writer.test.mjs',
});

export const laneFileCondition = file => `\${{ inputs.sha == github.sha || hashFiles('${file}') != '' }}`;

export const SHA_VERIFIER = `node --input-type=module -e "
  import {execFileSync} from 'node:child_process';
  const expected = process.env.EXPECTED_SHA;
  if (!/^[a-f0-9]{40}$/.test(expected) || execFileSync('git', ['rev-parse', 'HEAD'], {encoding:'utf8'}).trim() !== expected) process.exit(1);
"`;

export const MANUAL_AGGREGATE = `node --input-type=module -e "
  import fs from 'node:fs';
  const stages = JSON.parse(process.env.STAGE_RESULTS);
  const required = ['lint', 'node-tests', 'bun-tests', 'typescript'];
  if (Object.keys(stages).length !== required.length || required.some(id => stages[id]?.result !== 'success')) {
    console.error('Manual development checks rejected:', process.env.STAGE_RESULTS);
    process.exit(1);
  }
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'rust_allowed=true\\n');
  console.log('Temporary manual development checks passed. Automated translation checks are suspended; strict parity is unverified. Same-SHA Rust CI may now run; its failures remain fatal.');
"`;

const RUNNER_DIAGNOSTICS = `printf 'Available CPUs reported by Node\\n'
node -p 'require("node:os").availableParallelism()'
for metric in /sys/fs/cgroup/cpu.max /sys/fs/cgroup/cpu.stat /proc/pressure/{cpu,io,memory}; do
  if [ -r "$metric" ]; then
    printf '%s\\n' "$metric"
    cat "$metric"
  fi
done`;

const JS_INSTALL = 'npm ci --prefix js --ignore-scripts';
const BENCHMARK_BASE_CONDITION = "${{ github.event_name == 'pull_request' && inputs.sha == github.event.pull_request.base.sha && inputs.sha == '9c5aee13fd88f4a1174ce83f9f943f7574a12517' }}";
export const PREPARE_BENCHMARK_BASE_COMPILER = Object.freeze({
  name: "Prepare the benchmark base's compatible TypeScript toolchain",
  if: BENCHMARK_BASE_CONDITION,
  env: { TYPESCRIPT_LOCK_SHA: '481fd09a5f8419a210846b3e6863f7e6b2ec6f54' },
  'working-directory': '${{ runner.temp }}',
  run: `toolchain_dir="$RUNNER_TEMP/benchmark-typescript"
mkdir -- "$toolchain_dir"
git -C "$toolchain_dir" init --quiet
git -C "$toolchain_dir" fetch --no-tags --depth=1 https://github.com/link-assistant/router.git "$TYPESCRIPT_LOCK_SHA"
git -C "$toolchain_dir" show "$TYPESCRIPT_LOCK_SHA:js/package.json" > "$toolchain_dir/package.json"
git -C "$toolchain_dir" show "$TYPESCRIPT_LOCK_SHA:js/package-lock.json" > "$toolchain_dir/package-lock.json"
npm ci --prefix "$toolchain_dir" --ignore-scripts
test "$(node "$toolchain_dir/node_modules/typescript/bin/tsc" --version)" = 'Version 5.9.3'
printf 'Benchmark base uses lockfile-installed TypeScript 5.9.3 from %s\\n' "$TYPESCRIPT_LOCK_SHA"`,
});

export const APPLY_BENCHMARK_BASE_COMPILER = Object.freeze({
  name: 'Apply the verified compiler to the benchmark base',
  if: BENCHMARK_BASE_CONDITION,
  // Only install the historical compiler into the runner's ignored dependencies.
  // All source, test commands, deadlines and the benchmark base SHA stay intact.
  run: `toolchain_dir="$RUNNER_TEMP/benchmark-typescript"
trap 'rm -rf -- "$toolchain_dir"' EXIT
mv js/node_modules/typescript "$toolchain_dir/replaced-typescript"
mv "$toolchain_dir/node_modules/typescript" js/node_modules/typescript
git diff --exit-code HEAD --`,
});

export const INSTALLS = Object.freeze({
  lint: ['npm ci --prefix scripts/ci --ignore-scripts', JS_INSTALL],
  'node-tests': [JS_INSTALL],
  'bun-tests': [JS_INSTALL],
  typescript: [JS_INSTALL, 'npm ci --prefix ui --ignore-scripts'],
});

export const MANUAL_OUTPUTS = Object.freeze({
  rust_allowed: {
    description: 'True only after every active manual development stage passed for this SHA; never strict parity',
    value: '${{ jobs.complete.outputs.rust_allowed }}',
  },
});

const CHECKOUT = Object.freeze({
  uses: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
  with: { 'persist-credentials': false, ref: '${{ inputs.sha }}' },
});
const VERIFY_CHECKOUT = Object.freeze({
  name: 'Verify immutable source commit', env: { EXPECTED_SHA: '${{ inputs.sha }}' }, run: SHA_VERIFIER,
});

export function manualJobs() {
  const jobs = Object.fromEntries(MANUAL_STAGES.map(([id, commands]) => {
    const installNpm = { run: `npm install --global npm@${id === 'typescript' ? '11.21.3' : '12.2.3'} --ignore-scripts` };
    return [id, {
      'runs-on': 'ubuntu-24.04',
      'timeout-minutes': id === 'typescript' ? 25 : 15,
      steps: [
        ...(id === 'lint' ? [CHECKOUT] : []),
        // The native compiler guards require Node's named isProxy binding.
        { uses: 'actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1', with: {
          'node-version': id === 'typescript' ? '20.20.2' : '26.13.1',
          'package-manager-cache': false,
        } },
        ...(['lint', 'bun-tests', 'typescript'].includes(id) ? [{
          uses: 'oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6',
          with: { 'bun-version': '1.4.5', 'no-cache': true },
        }] : []),
        ...(id === 'lint'
          ? [VERIFY_CHECKOUT, installNpm]
          : [installNpm, PREPARE_BENCHMARK_BASE_COMPILER, CHECKOUT, VERIFY_CHECKOUT]),
        ...INSTALLS[id].flatMap(run => id !== 'lint' && run === JS_INSTALL
          ? [{ run }, APPLY_BENCHMARK_BASE_COMPILER]
          : [{ run }]),
        ...commands.map(run => (LANE_FILES[run] ? { if: laneFileCondition(LANE_FILES[run]), run } : { run })),
        ...(id === 'node-tests' ? [{
          name: 'Collect runner scheduling diagnostics', if: "${{ always() && runner.debug == '1' }}",
          'continue-on-error': true, run: RUNNER_DIAGNOSTICS,
        }] : []),
        ...(id === 'typescript' ? [{
          name: 'Preserve complete Node deadline audit and raw streams',
          if: '${{ always() }}',
          uses: 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',
          with: { name: "node-case-deadlines-${{ github.job }}-${{ inputs.evidence-scope && format('{0}-', inputs.evidence-scope) || '' }}${{ inputs.sha }}",
            path: 'js/node_modules/.node-case-deadlines/', 'include-hidden-files': true,
            'if-no-files-found': 'error', 'retention-days': 7 },
        }] : []),
      ],
    }];
  }));
  jobs.complete = {
    name: 'JavaScript fully green',
    'runs-on': 'ubuntu-24.04', 'timeout-minutes': 5,
    needs: MANUAL_STAGES.map(([id]) => id),
    if: "${{ always() && (github.event_name != 'pull_request' || !cancelled()) }}",
    outputs: { rust_allowed: '${{ steps.admit.outputs.rust_allowed }}' },
    steps: [{ name: 'Require every active development stage; report suspended checks', id: 'admit',
      env: { STAGE_RESULTS: '${{ toJSON(needs) }}' }, run: MANUAL_AGGREGATE }],
  };
  return jobs;
}
