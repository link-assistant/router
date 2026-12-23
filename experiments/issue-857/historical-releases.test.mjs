import assert from 'node:assert/strict';
import test from 'node:test';
import { expectedReleaseAssets, inspectHistoricalReleases, observeReleaseInventory, refreshInventory } from '../../scripts/check-historical-releases.mjs';

const release = (tag_name, { draft = false, prerelease = false, assets = [], body } = {}) => ({
  tag_name, draft, prerelease, assets, body,
});

test('recorded supersession clears the four interrupted releases and preserves historical asset errors', () => {
  const tags = ['v1.30.0', 'v1.31.0', 'v1.31.1', 'v1.31.2', 'v1.31.3', 'v1.31.4'];
  const marker = '<!-- router-superseded:v1.31.4 -->';
  const staged = tags.slice(1, -1).map(tag => release(tag, { prerelease: true, body: marker }));
  const stable = release('v1.31.4');
  const older = release('v1.30.0', { body: marker });
  const requiredAssets = tag => tag === older.tag_name ? ['original.tar.gz'] : [];
  const historical = inspectHistoricalReleases([[...staged, older, stable]], tags, requiredAssets);
  assert.deepEqual(historical, { pending: [], incompleteAssets: [{ tag: older.tag_name, missing: ['original.tar.gz'] }] });

  const unaudited = release('v1.31.3', { prerelease: true, body: '<!-- router-superseded:v1.99.0 -->' });
  const wrongMarker = inspectHistoricalReleases([[...staged.slice(0, -1), unaudited, older, stable]], tags, legacyTag);
  assert.deepEqual(wrongMarker.pending, [{ tag: 'v1.31.3', draft: false, assetCount: 0 }]);
});
const legacyTag = () => [];

test('all superseded stable-version staging releases are visible across API pages', () => {
  const pages = [[
    release('v1.9.0', { prerelease: true }),
    release('v1.10.0', { prerelease: true, assets: [{}] }),
    release('v1.1.0', { draft: true }),
    release('v1.11.0-rc.1', { prerelease: true }),
  ], [
    release('v1.11.0'),
    release('v1.12.0', { prerelease: true }),
    release('v1.0.0', { prerelease: true }),
    release('v99.0.0'),
  ]];
  const mergedTags = ['v1.1.0', 'v1.9.0', 'v1.10.0', 'v1.11.0-rc.1', 'v1.11.0', 'v1.12.0'];
  assert.deepEqual(inspectHistoricalReleases(pages, mergedTags, legacyTag), {
    pending: [
      { tag: 'v1.10.0', draft: false, assetCount: 1 },
      { tag: 'v1.9.0', draft: false, assetCount: 0 },
      { tag: 'v1.1.0', draft: true, assetCount: 0 },
    ],
    incompleteAssets: [],
  });
});

test('historical recovery requires uploaded assets when the immutable tag has a native publication job', () => {
  const tags = ['v0.1.0', 'v1.28.1', 'v1.30.0'];
  const latest = release('v1.30.0');
  const legacy = release('v0.1.0');
  const expected = ['router.tar.gz', 'router.sha256'];
  const requiredAssets = tag => tag === 'v1.28.1' ? expected : [];
  const inspect = oldRelease => inspectHistoricalReleases([[latest, oldRelease, legacy]], tags, requiredAssets);
  assert.equal(inspect(release('v1.28.1', { prerelease: true })).pending.length, 1);
  assert.deepEqual(inspect(release('v1.28.1')), {
    pending: [], incompleteAssets: [{ tag: 'v1.28.1', missing: expected }],
  });
  const uploaded = { name: 'router.tar.gz', state: 'uploaded', size: 3 };
  assert.deepEqual(inspect(release('v1.28.1', { assets: [uploaded, { name: 'router.sha256', state: 'new' }] })), {
    pending: [], incompleteAssets: [{ tag: 'v1.28.1', missing: ['router.sha256'] }],
  });
  assert.deepEqual(inspect(release('v1.28.1', { assets: [uploaded, { name: 'router.sha256', state: 'uploaded', size: 0 }] })), {
    pending: [], incompleteAssets: [{ tag: 'v1.28.1', missing: ['router.sha256'] }],
  });
  assert.deepEqual(inspect(release('v1.28.1', { assets: [uploaded, { name: 'router.sha256', state: 'uploaded', size: 3 }] })), {
    pending: [], incompleteAssets: [],
  });
  assert.throws(() => inspectHistoricalReleases([[latest, latest]], tags, legacyTag), /duplicate/);
  assert.throws(() => inspectHistoricalReleases([[latest]], [], legacyTag), /match the merged tags/);
});

test('release assets match the architecture and integrations declared by the immutable tag', () => {
  const workflow = '.github/workflows/release.yml';
  const fixture = jobs => (command, args) => {
    assert.equal(command, 'git');
    if (args[0] === 'ls-tree') {
      assert.deepEqual(args.slice(1), ['--name-only', 'v0.72.0', '--', workflow]);
      return workflow + '\n';
    }
    assert.deepEqual(args, ['show', `v0.72.0:${workflow}`]);
    return ['jobs:', '  publish-release-artifacts:', '    strategy:', '      matrix:', '        include:', ...jobs, ''].join('\r\n');
  };
  const linux = fixture(['          - arch: amd64', '            runner: ubuntu-24.04']);
  assert.deepEqual(expectedReleaseAssets('v0.72.0', linux), [
    'link-assistant-router-0.72.0-linux-amd64.tar.gz',
    'link-assistant-router-0.72.0-amd64.cdx.json',
    'link-assistant-router-0.72.0-amd64.sha256',
  ]);
  const macos = fixture(['          - os: darwin', '            arch: arm64', '  publish-integration-artifacts:']);
  assert.deepEqual(expectedReleaseAssets('v0.72.0', macos), [
    'link-assistant-router-0.72.0-darwin-arm64.tar.gz',
    'link-assistant-router-0.72.0-darwin-arm64.cdx.json',
    'link-assistant-router-0.72.0-darwin-arm64.sha256',
    'link-assistant-router-0.72.0.tgz',
    'link_assistant_router-0.72.0-py3-none-any.whl',
    'link_assistant_router-0.72.0.tar.gz',
    'router-contracts-0.72.0.tar.gz',
    'router-integrations-0.72.0.sha256',
  ]);
  const crate = fixture(['          - arch: amd64', '  publish-integration-artifacts:', '      - name: Package the exact crates.io source archive']);
  assert.deepEqual(expectedReleaseAssets('v0.72.0', crate).filter(name => name.endsWith('.crate')), [
    'link-assistant-router-0.72.0.crate',
  ]);
  assert.deepEqual(expectedReleaseAssets('v0.1.0', (_command, args) => {
    assert.deepEqual(args, ['ls-tree', '--name-only', 'v0.1.0', '--', workflow]);
    return '';
  }), []);
  assert.throws(() => expectedReleaseAssets('v0.72.0', fixture([])), /native release matrix/);
  assert.throws(() => expectedReleaseAssets('v0.72.0', () => { throw new Error('inaccessible tag'); }), /inaccessible tag/);
});

const now = Date.parse('2026-12-06T15:50:15Z');
const revision = 'a'.repeat(40);
const parent = 'b'.repeat(40);
const active = {
  id: 21, run_attempt: 1, head_sha: revision, status: 'in_progress', conclusion: null,
  run_started_at: '2026-12-06T15:20:00Z',
};

function observe(overrides = {}) {
  return observeReleaseInventory({
    pages: [[release('v1.30.0')]],
    tags: ['v1.30.0', 'v1.31.0'],
    scheduled: true, now,
    revisionFor: tag => {
      assert.equal(tag, 'v1.31.0');
      return revision;
    },
    taggedRuns: (version, sha) => {
      assert.equal(version, '1.31.0');
      assert.equal(sha, revision);
      return [active];
    },
    activeCreation: () => undefined,
    requiredAssets: legacyTag,
    ...overrides,
  });
}

test('a tag pushed before its release page is pending while exact tagged publication is active', { timeout: 1000 }, () => {
  const result = observe();
  assert.deepEqual(result.outstanding, []);
  assert.deepEqual(result.publication, { tag: 'v1.31.0', state: 'missing release', run: active });
  const draft = observe({ pages: [[release('v1.30.0'), release('v1.31.0', { draft: true })]] });
  assert.equal(draft.publication.state, 'draft');
});

test('only the exact active version-creation run covers the period before tag dispatch', { timeout: 1000 }, () => {
  const creation = { ...active, head_sha: parent };
  const check = run => observe({
    taggedRuns: () => [],
    activeCreation: (version, sha) => {
      assert.equal(version, '1.31.0');
      assert.equal(sha, revision);
      return { run, parent };
    },
  });
  assert.equal(check(creation).publication.run, creation);
  assert.equal(check(active).outstanding[0].tag, 'v1.31.0');
  assert.equal(check({ ...creation, status: 'completed', conclusion: 'success' }).publication, undefined);
});

test('a prerelease with failed, stale, wrong-SHA, or unverified publication remains actionable', { timeout: 1000 }, () => {
  for (const run of [
    { ...active, status: 'completed', conclusion: 'failure' },
    { ...active, status: 'completed', conclusion: 'success' },
    { ...active, status: 'completed', conclusion: 'cancelled' },
    { ...active, run_started_at: '2026-12-06T11:00:00Z' },
    { ...active, head_sha: parent },
  ]) {
    const result = observe({
      pages: [[release('v1.30.0'), release('v1.31.0', { prerelease: true, assets: [{}] })]],
      taggedRuns: () => [run, active],
      activeCreation: () => assert.fail('an existing tagged run takes precedence'),
    });
    assert.equal(result.publication, undefined);
    assert.deepEqual(result.outstanding, [{ tag: 'v1.31.0', state: 'prerelease', run }]);
  }
  assert.equal(observe({ taggedRuns: () => [] }).outstanding[0].state, 'missing release');
  assert.equal(observe({ scheduled: false }).publication, undefined);
});

test('pending publication preserves other current and historical findings until stable promotion', { timeout: 1000 }, () => {
  const pages = [[
    release('v1.22.0'), release('v1.25.0', { prerelease: true }), release('v1.30.0'),
    release('v1.30.1', { prerelease: true }), release('v1.31.0', { prerelease: true }),
  ]];
  const tags = pages[0].map(row => row.tag_name);
  const result = observe({ pages, tags, requiredAssets: () => ['router.tar.gz'] });
  assert.equal(result.publication.tag, 'v1.31.0');
  assert.deepEqual(result.outstanding, [{ tag: 'v1.30.1', state: 'prerelease' }]);
  assert.deepEqual(result.pending, [{ tag: 'v1.25.0', draft: false, assetCount: 0 }]);
  assert.deepEqual(result.incompleteAssets, [{ tag: 'v1.22.0', missing: ['router.tar.gz'] }]);

  const complete = observe({
    pages: [[release('v1.30.0'), release('v1.31.0')]],
    taggedRuns: () => assert.fail('stable promotion requires no active-run allowance'),
  });
  assert.deepEqual(complete, { outstanding: [], publication: undefined, pending: [], incompleteAssets: [] });
});

test('a direct stable page defers scheduled verification only for active exact-tag delivery', { timeout: 1000 }, () => {
  const pages = [[release('v1.30.0'), release('v1.30.1', { prerelease: true }), release('v1.31.0')]];
  const coreFirst = tag => tag === 'v1.31.0';
  const setup = { pages, tags: pages[0].map(row => row.tag_name), coreFirst, requiredAssets: () => ['router.tar.gz'] };
  const result = observe(setup);
  assert.deepEqual(result.publication, { tag: 'v1.31.0', state: 'stable', run: active });
  assert.deepEqual(result.pending, []);
  assert.deepEqual(result.incompleteAssets, [{ tag: 'v1.30.0', missing: ['router.tar.gz'] }]);

  const failed = { ...active, status: 'completed', conclusion: 'failure' };
  for (const change of [{ taggedRuns: () => [failed] }, { taggedRuns: () => [{ ...active, head_sha: parent }] }, { scheduled: false }]) {
    const observed = observe({ ...setup, ...change });
    assert.equal(observed.publication, undefined);
    assert.deepEqual(observed.pending, [{ tag: 'v1.30.1', draft: false, assetCount: 0 }]);
  }
});

test('refresh suspect uploads once and keep unresolved historical gaps fatal', { timeout: 1000 }, async () => {
  const tags = ['v1.15.0', 'v1.16.0'];
  const uploaded = { name: 'router.tar.gz', state: 'uploaded', size: 31 };
  const latest = release(tags[1], { assets: [uploaded] });
  const historical = release(tags[0], { assets: [{ ...uploaded, size: '31' }] });
  for (const exact of [null, historical, release(tags[0], { assets: [uploaded] })]) {
    const calls = [];
    const { pages, requiredAssets } = await refreshInventory({
      pages: [[latest], [historical]], tags, expected: () => [uploaded.name],
      lookup: tag => { calls.push(tag); return exact; },
    });
    assert.deepEqual(calls, [tags[0]]);
    const { incompleteAssets } = inspectHistoricalReleases(pages, tags, requiredAssets);
    assert.deepEqual(incompleteAssets, exact?.assets[0] === uploaded ? [] :
      [{ tag: tags[0], missing: [uploaded.name] }]);
  }
});
