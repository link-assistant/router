#!/usr/bin/env node
// Every runner job is gated, even if its shell script hides a Rust/Docker build.
// YAML is parsed structurally; comments, quoted strings, matrices and multiline
// conditions cannot masquerade as dependencies or satisfy this policy.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parityCheckBudgets } from './parity-check-budgets.mjs';
import { auditReleaseHelper, isCiObserverJob } from './ci-observer-jobs.mjs';
import { auditPrConcurrency, auditPrScope, auditScopeWorkflow, auditScopedGate, auditSecretScan, GROUPED_PR_INPUT, isPrProfileJob, SCOPE_WORKFLOW, SECRET_SCAN_WORKFLOW, usesScope } from './ci-scope-policy.mjs';
import { groupedPullRequests, scopedWorkflows } from './ci-scope.mjs';
import {DRAFT_SUPPLEMENTS,DRAFT_SUPPLEMENT_CONDITION,DRAFT_SUPPLEMENT_PR_TYPES,readFixedNineDraftWorkflowSources} from './fixed-nine-draft-policy.mjs';
const require = createRequire(new URL('./ci/package.json', import.meta.url));
const { parseDocument } = require('yaml');
export const STAGES = ['lint', 'node-tests', 'bun-tests', 'typescript', 'parity', 'translation', 'translation-freshness', 'profile-matrix', 'owned-profile-matrix', 'reverse-translation', 'reverse-bun', 'reverse-freshness'];
const nodeShards = Array.from({length:16}, (_,index) => index+1);
const bunShards = Array.from({length:8}, (_,index) => index+1);
const draftSupplementNames=new Set(DRAFT_SUPPLEMENTS);
function exact(a,b,depth=0){if(Object.is(a,b))return true;if(depth>=64||!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b)||Array.isArray(a)&&a.length!==b.length)return false;const left=Object.keys(a).sort(),right=Object.keys(b).sort();return left.length===right.length&&left.every((key,index)=>key===right[index]&&exact(a[key],b[key],depth+1));}
// Immutable reviewed source DATA supplies only this fixed table. It does not
// make skipped callers successful stages or grant Rust admission.
const reviewedDraftSupplementals=new Map(readFixedNineDraftWorkflowSources().files.filter(row=>draftSupplementNames.has(path.basename(row.path))).map(row=>{
 const document=parseDocument(row.after,{uniqueKeys:true,version:'1.2'});if(document.errors.length)throw TypeError('Fixed-nine reviewed workflow grammar differs');return [path.basename(row.path),document.toJS()];
}));
const manualBaseCoverageInput = {
  description: 'Measure full coverage of the selected base with the current toolchain',
  type: 'boolean',
  default: false,
};

export function reviewedSupplementTrigger(name, workflow, reviewed, scoped) {
  const expected = structuredClone(reviewed.on);
  if (scoped && name === 'benchmarks.yml') {
    delete expected.pull_request;
    expected.push = { branches: ['main'] };
    expected.workflow_dispatch.inputs.base = {
      description: 'Commit, branch or tag to compare against (defaults to the first parent)',
    };
  } else if (scoped && Object.hasOwn(groupedPullRequests, name)) {
    delete expected.pull_request;
    expected.workflow_call = GROUPED_PR_INPUT;
    if (name === 'macos-keychain.yml') {
      delete expected.schedule;
      delete expected.workflow_dispatch;
    }
  } else if (scoped) delete expected.pull_request.paths;
  else if (name === 'mutants.yml') {
    const paths = expected.pull_request.paths;
    paths.splice(paths.indexOf('.github/workflows/mutants.yml'), 0, 'scripts/prepare-mutation-target.py');
  }
  if (name !== 'benchmarks.yml') return exact(workflow.on, expected);
  const coverageMode = workflow.jobs?.compare?.env?.MEASURE_BASE_COVERAGE;
  const dispatchInputs = workflow.on?.workflow_dispatch?.inputs ?? {};
  if (!Object.hasOwn(dispatchInputs, 'measure_base_coverage')) {
    return exact(workflow.on, expected) && coverageMode === undefined;
  }
  expected.workflow_dispatch.inputs.measure_base_coverage = manualBaseCoverageInput;
  return exact(workflow.on, expected) &&
    coverageMode === "${{ github.event_name == 'workflow_dispatch' && inputs.measure_base_coverage }}";
}

function auditDraftSupplement(name,workflow,errors,scoped){
 const reviewed=reviewedDraftSupplementals.get(name),trigger=workflow.on?.pull_request;
 const separate = scoped && (Object.hasOwn(groupedPullRequests, name) || name === 'benchmarks.yml');
 if((!separate && !exact(trigger?.types,DRAFT_SUPPLEMENT_PR_TYPES))||!reviewedSupplementTrigger(name,workflow,reviewed,scoped))errors.push(`${name}: fixed-nine reviewed PR activities/paths and other triggers differ`);
 const javascript = { ...workflow.jobs?.javascript };
 if (scoped) {
   delete javascript.needs;
   javascript.if = DRAFT_SUPPLEMENT_CONDITION;
 }
 if (!exact(javascript,reviewed.jobs.javascript)) errors.push(`${name}/javascript: exact fixed-nine draft caller gate missing`);
}

const success = (id) => `needs.${id}.result == 'success'`;
// Compare executable reviewed programs, rather than finding reassuring words
// in comments or strings that a no-op verifier could carry.
const normalizeProgram = program => String(program ?? '').trim().split('\n').map(line => line.trim()).join('\n');
const shaVerifier = normalizeProgram(`node --input-type=module -e "
  import {execFileSync} from 'node:child_process';
  const expected = process.env.EXPECTED_SHA;
  if (!/^[a-f0-9]{40}$/.test(expected) || execFileSync('git', ['rev-parse', 'HEAD'], {encoding:'utf8'}).trim() !== expected) process.exit(1);
"`);
const aggregateVerifier = normalizeProgram(`node --input-type=module -e "
  const stages = Object.values(JSON.parse(process.env.STAGE_RESULTS));
  if (stages.length !== 12 || stages.some(stage => stage.result !== 'success')) {
    console.error('JavaScript gate rejected:', process.env.STAGE_RESULTS);
    process.exit(1);
  }
"`);

export function guarded(condition, id) {
  const value = String(condition ?? '').trim().replace(/^\$\{\{\s*|\s*\}\}$/g, '');
  if (value === success(id)) return true;
  if (!value.startsWith(`${success(id)} && (`) || !value.endsWith(')')) return false;
  // Ensure the entire remaining condition is one parenthesized expression.
  let depth = 0, quote = '';
  const suffix = value.slice(success(id).length + 4);
  for (let index = 0; index < suffix.length; index++) {
    const ch = suffix[index];
    if (quote) { if (ch === quote) quote = ''; continue; }
    if (ch === "'" || ch === '"') { quote = ch; continue; }
    if (ch === '(') depth++;
    if (ch === ')' && --depth === 0) return index === suffix.length - 1;
  }
  return false;
}
function nestedGuard(condition, first, second) {
  const value = String(condition ?? '').trim().replace(/^\$\{\{\s*|\s*\}\}$/g, '');
  return guarded(value, first) && guarded(value.slice(success(first).length + 5, -1), second);
}
function dependencies(job) { return Array.isArray(job.needs) ? job.needs : job.needs ? [job.needs] : []; }
const groupedPrerequisites = {
  'benchmarks.yml': { 'base-javascript': ['resolve-base'], compare: ['base-javascript', 'resolve-base'] },
  'upgrade-matrix.yml': { upgrade: ['releases', 'build'] },
};
function groupedJobGuarded(name, id, job) {
  // The PR caller skips the child's redundant scope job. Override GitHub's
  // implicit success() and check every direct prerequisite explicitly.
  const prerequisites = groupedPrerequisites[name]?.[id] ?? [];
  const conditions = prerequisites.map(success);
  if (name === 'bindings.yml' && id === 'semver') conditions.push("github.event_name == 'pull_request'");
  if (name === 'macos-keychain.yml' && id === 'keychain') conditions.push('false');
  const required = `!cancelled() && ${success('javascript')}`;
  const expected = conditions.length ? `${required} && (${conditions.join(' && ')})` : required;
  const condition = String(job.if ?? '').trim().replace(/^\$\{\{\s*|\s*\}\}$/g, '');
  return condition === expected && exact(dependencies(job), ['javascript', ...prerequisites]);
}
// Reuse only a bounded, private, immutable syntax tree for identical complete
// source text. Every policy assertion and current parity budget still runs on
// each call; no successful audit or caller-owned object is cached.
const syntaxCache=new Map();let syntaxBytes=0;
const syntaxLimit=8*1024*1024;
function immutableSyntax(value){
  const pending=[value],objects=[],seen=new Set();
  while(pending.length){const item=pending.pop();if(!item||typeof item!=='object'||seen.has(item))continue;seen.add(item);
    if(![Object.prototype,Array.prototype,null].includes(Object.getPrototypeOf(item)))return false;
    objects.push(item);for(const child of Object.values(item))pending.push(child);
  }
  for(const item of objects)Object.freeze(item);return true;
}
function parse(source, name, errors) {
  const cached=syntaxCache.get(name);if(cached&&cached.source===source)return cached.value;
  const document = parseDocument(source, { uniqueKeys: true, version: '1.2' });
  for (const error of document.errors) errors.push(`${name}: ${error.message}`);
  const value=document.toJS()??{};
  if(typeof source==='string'&&!document.errors.length&&source.length<=syntaxLimit/2&&immutableSyntax(value)){
    if(cached){syntaxCache.delete(name);syntaxBytes-=cached.bytes;}
    const bytes=source.length*2;
    while(syntaxCache.size>=32||syntaxBytes+bytes>syntaxLimit){const [key,entry]=syntaxCache.entries().next().value;syntaxCache.delete(key);syntaxBytes-=entry.bytes;}
    syntaxCache.set(name,{source,value,bytes});syntaxBytes+=bytes;
  }
  return value;
}
export function auditWorkflows(sources) {
  const errors = [];
  const documents = new Map(Object.entries(sources).map(([name, source]) => [name, parse(source, name, errors)]));
  const gateName = 'javascript-first.yml';
  const gate = documents.get(gateName);
  if (!gate) errors.push(`${gateName}: missing reusable gate`);
  else {
    if (!gate.on?.workflow_call || Object.keys(gate.on).some(key => key !== 'workflow_call')) errors.push(`${gateName}: must only be workflow_call`);
    if (gate.on?.workflow_call?.inputs?.sha?.required !== true) errors.push(`${gateName}: required immutable SHA input missing`);
    const required = {
      lint: ['node scripts/prepare-bun-reverse-files.mjs --check', 'node scripts/lint-js-first.mjs', 'node --test --test-concurrency=1 scripts/test/run-bun-forward-files.test.mjs scripts/test/run-bun-reverse-files.test.mjs scripts/test/bun-reverse-inputs.test.mjs', 'node --test scripts/test/check-js-first-workflows.test.mjs', 'node --test scripts/test/check-js-first-local.test.mjs', 'node scripts/check-js-first-workflows.mjs'],
      'node-tests': ['npm run native:test --prefix js'],
      'bun-tests': ['npm run native:test:bun --prefix js'],
      typescript: ['node scripts/run-node-tests.mjs --outer-timeout-ms=180000 scripts/test/node-case-deadlines.test.mjs', 'npm run typecheck --prefix js', 'npm run native:typecheck --prefix js', 'node scripts/regenerate-native-typescript.mjs --check', 'node scripts/check-native-typescript.mjs', 'node scripts/run-node-tests.mjs --outer-timeout-ms=900000 tools/translation/js-to-rust/test/native-typescript.test.mjs', 'node js/node_modules/typescript/bin/tsc -p tools/translation/tsconfig.json', 'node tools/translation/check-typescript-fixtures.mjs', 'node scripts/check-profile-typescript.mjs', 'node scripts/check-owned-definition-typescript.mjs', 'node tools/translation/serialization-schema/native-descriptor.mjs --check', 'node tools/translation/serialization-schema/check-descriptor-typescript.mjs', 'node tools/translation/serialization-schema/bulk.mjs --check', 'node tools/translation/serialization-schema/check-bulk-typescript.mjs', 'node scripts/build-js-first-ui.mjs'],
      parity: ['node --test --test-concurrency=2 experiments/issue-759/acceptance/*.test.mjs', 'node scripts/check-router-parity.mjs --strict'],
      translation: ['node scripts/run-node-test-shard.mjs --outer-timeout-ms=3600000 --whole-file-shard=${{ matrix.shard }}/16 --test-concurrency=1 tools/translation/test/*.test.mjs tools/translation/serialization-schema/*.test.mjs'],
      'translation-freshness': ['node scripts/translate-router-with-draft-custody.mjs --check', 'node scripts/translate-router.mjs --retain-output-text --owned-core-definitions --check'],
      'profile-matrix': ['node scripts/translate-router.mjs --profile-matrix --check'],
      'owned-profile-matrix': ['node scripts/translate-router.mjs --retain-output-text --owned-core-definitions --profile-matrix --check'],
      'reverse-translation': ['node scripts/run-node-test-shard.mjs --outer-timeout-ms=900000 --whole-file-shard=${{ matrix.shard }}/16 --test-concurrency=1 tools/translation/js-to-rust/test/*.test.mjs'],
      'reverse-bun': ['node scripts/run-bun-reverse-shard.mjs --whole-file-shard ${{ matrix.shard }}/8 --output-root js/node_modules/.bun-reverse-files'],
      'reverse-freshness': ['node scripts/regenerate-js-first.mjs --check', 'node scripts/regenerate-js-first.mjs --owned-core-definitions --check', 'node scripts/regenerate-js-first.mjs --owned-core-definitions --profile-matrix --check'],
    };
    required.lint.push('node --test scripts/test/run-node-test-shard.test.mjs', 'node scripts/prepare-bun-reverse-shard.mjs --check', 'node --test scripts/test/bun-reverse-shard.test.mjs');
    const packageInstall = 'npm ci --prefix js --ignore-scripts';
    for (const id of STAGES) {
      const job = gate.jobs?.[id];
      if (!job || !job['runs-on'] || Object.hasOwn(job, 'if') || job['continue-on-error'] || job.strategy?.['fail-fast'] === true) errors.push(`${gateName}/${id}: required unconditional failing stage missing`);
      const runs = (job?.steps ?? []).map(step => step.run);
      let deadlineEvidenceUpload = null;
      let matrixEvidenceUpload = null;
      let bulkEvidenceUpload = null;
      if(id==='translation'){
        if(job?.['timeout-minutes']!==60||Object.hasOwn(job??{},'needs')||!exact(job?.strategy,{'fail-fast':false,matrix:{shard:nodeShards}}))errors.push(`${gateName}/${id}: exact exhaustive sixteen whole-file shards with original budget required`);
        if(runs.filter(run=>run===required.translation[0]).length!==1||runs.some(run=>required['translation-freshness'].includes(run)))errors.push(`${gateName}/${id}: whole-file cohort must run exactly once and freshness must remain independent`);
      }
      if(id==='translation-freshness'){
        if(job?.['timeout-minutes']!==60||Object.hasOwn(job??{},'needs')||Object.hasOwn(job??{},'strategy'))errors.push(`${gateName}/${id}: independent unconditional original freshness job required`);
        for(const command of required[id])if(runs.filter(run=>run===command).length!==1)errors.push(`${gateName}/${id}: original freshness must run exactly once`);
        const uploads=(job?.steps??[]).filter(step=>step.uses==='actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9');
        const upload=uploads.length===1?uploads[0]:null;
        const valid=upload&&!Object.hasOwn(upload,'run')&&job.steps.at(-1)===upload&&upload.if==='${{ always() }}'&&!upload['continue-on-error']&&upload.with?.name==='bulk-drafts-${{ inputs.sha }}'&&upload.with?.path==='js/node_modules/.bulk-drafts/'&&upload.with?.['include-hidden-files']===true&&upload.with?.['if-no-files-found']==='error'&&upload.with?.['retention-days']===7&&job.env?.ROUTER_BULK_DRAFT_DIRECTORY==='js/node_modules/.bulk-drafts';
        if(!valid)errors.push(`${gateName}/${id}: missing mandatory command evidence: complete unqualified canonical draft custody missing`);
        else bulkEvidenceUpload=upload;
      }
      if(['reverse-translation','reverse-bun'].includes(id)){
        const shards=id==='reverse-translation'?nodeShards:bunShards;
        if(job?.['timeout-minutes']!==15||Object.hasOwn(job??{},'needs')||!exact(job?.strategy,{'fail-fast':false,matrix:{shard:shards}}))errors.push(`${gateName}/${id}: exact exhaustive ${shards.length} reverse whole-file shards with original budget required`);
        if(runs.filter(run=>run===required[id][0]).length!==1||runs.some(run=>required['reverse-freshness'].includes(run)||required[id==='reverse-bun'?'reverse-translation':'reverse-bun'].includes(run)))errors.push(`${gateName}/${id}: whole reverse cohort must run exactly once and other engine/freshness must remain independent`);
      }
      if(id==='reverse-freshness'){
        if(job?.['timeout-minutes']!==15||Object.hasOwn(job??{},'needs')||Object.hasOwn(job??{},'strategy'))errors.push(`${gateName}/${id}: independent unconditional original reverse freshness job required`);
        for(const command of required[id])if(runs.filter(run=>run===command).length!==1)errors.push(`${gateName}/${id}: original reverse freshness must run exactly once`);
      }
      if(['profile-matrix','owned-profile-matrix'].includes(id)){
        const artifact=id==='profile-matrix'?'matrix-drafts-${{ inputs.sha }}':'matrix-owned-drafts-${{ inputs.sha }}';
        if(job?.['timeout-minutes']!==60||Object.hasOwn(job??{},'needs')||Object.hasOwn(job??{},'strategy'))errors.push(`${gateName}/${id}: independent original 60-minute matrix job required`);
        if(job?.env?.ROUTER_TRANSLATION_MATRIX_TRACE!=='1')errors.push(`${gateName}/${id}: live matrix worker diagnostics required`);
        for(const command of required[id])if(runs.filter(run=>run===command).length!==1)errors.push(`${gateName}/${id}: mandatory matrix command must run exactly once`);
        const other=id==='profile-matrix'?'owned-profile-matrix':'profile-matrix';
        if(runs.some(run=>required[other].includes(run)))errors.push(`${gateName}/${id}: independent original 60-minute matrix job cannot contain the other complete check`);
        const uploads=(job?.steps??[]).filter(step=>step.uses==='actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9');
        const upload=uploads.length===1?uploads[0]:null;
        const valid=upload&&!Object.hasOwn(upload,'run')&&job.steps.at(-1)===upload&&upload.if==='${{ always() }}'&&!upload['continue-on-error']&&upload.with?.name===artifact&&upload.with?.path==='js/node_modules/.matrix-drafts/'&&upload.with?.['include-hidden-files']===true&&upload.with?.['if-no-files-found']==='error'&&upload.with?.['retention-days']===7&&job.env?.ROUTER_MATRIX_DRAFT_DIRECTORY==='js/node_modules/.matrix-drafts';
        if(!valid)errors.push(`${gateName}/${id}: missing mandatory command evidence: complete unqualified matrix draft custody missing`);
        else matrixEvidenceUpload=upload;
      }
      if (['typescript', 'translation', 'reverse-translation', 'reverse-bun'].includes(id)) {
        const uploads = (job?.steps ?? []).filter(step => step.uses === 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9');
        const upload = uploads.length === 1 ? uploads[0] : null;
        const evidencePath = id === 'reverse-translation' ? 'js/node_modules/.node-case-deadlines/\n' : id === 'reverse-bun' ? 'js/node_modules/.bun-reverse-files/\n' : 'js/node_modules/.node-case-deadlines/';
        const evidenceName='node-case-deadlines-${{ github.job }}-${{ inputs.sha }}'+(['translation','reverse-translation','reverse-bun'].includes(id)?'-${{ matrix.shard }}':'');
        const validShape = upload && !Object.hasOwn(upload, 'run') && job.steps.at(-1) === upload && upload.with?.name === evidenceName && upload.with?.path === evidencePath && upload.with?.['include-hidden-files'] === true && upload.with?.['if-no-files-found'] === 'error';
        if (!validShape) errors.push(`${gateName}/${id}: missing mandatory command evidence uploader for complete Node deadline receipts/raws`);
        if (upload && upload.if !== '${{ always() }}') errors.push(`${gateName}/${id}: conditional deadline evidence loss is forbidden`);
        if (upload?.['continue-on-error']) errors.push(`${gateName}/${id}: deadline evidence uploader cannot ignore failures`);
        // Only this fully checked non-run action may retain evidence after a
        // failure. A name/uses marker never exempts an executable check.
        if (validShape && upload.if === '${{ always() }}' && !upload['continue-on-error']) deadlineEvidenceUpload = upload;
      }
      for (const command of required[id]) if (!runs.includes(command)) errors.push(`${gateName}/${id}: missing mandatory command ${command}`);
      const installations = id === 'lint'
        ? [['npm ci --prefix scripts/ci --ignore-scripts', required[id]], [packageInstall, ['node --test scripts/test/check-js-first-local.test.mjs', 'node --test scripts/test/run-node-test-shard.test.mjs', 'node scripts/prepare-bun-reverse-shard.mjs --check', 'node --test scripts/test/bun-reverse-shard.test.mjs']]]
        : [[packageInstall, required[id]]];
      if (id === 'typescript') installations.push(['npm ci --prefix ui --ignore-scripts', ['node scripts/build-js-first-ui.mjs']]);
      for (const [install, consumers] of installations) {
        const position = runs.indexOf(install);
        if (position < 0 || consumers.some(command => runs.indexOf(command) >= 0 && position >= runs.indexOf(command))) errors.push(`${gateName}/${id}: locked dependency install must precede its mandatory checks: ${install}`);
      }
      if (!(job?.steps ?? []).some(step => step.env?.EXPECTED_SHA === '${{ inputs.sha }}' && normalizeProgram(step.run) === shaVerifier)) errors.push(`${gateName}/${id}: immutable SHA verification missing`);
      for (const step of job?.steps ?? []) {
        if (step['continue-on-error'] || Object.hasOwn(step, 'if') && step !== deadlineEvidenceUpload && step !== matrixEvidenceUpload && step !== bulkEvidenceUpload) errors.push(`${gateName}/${id}: checks cannot be conditional or ignore failures`);
        if (step.uses?.startsWith('actions/checkout@') && step.with?.ref !== '${{ inputs.sha }}') errors.push(`${gateName}/${id}: checkout must use inputs.sha`);
        if (/\b(?:cargo|rustc|rust-script|clippy-driver)\b|rust-toolchain|docker\/(?:build|setup-buildx)/.test(`${step.uses ?? ''}\n${step.run ?? ''}`)) errors.push(`${gateName}/${id}: Rust must not execute inside JavaScript gate`);
      }
      if (['lint', 'bun-tests', 'typescript', 'translation', 'translation-freshness', 'reverse-translation', 'reverse-bun', 'reverse-freshness'].includes(id) && !(job?.steps ?? []).some(step => step.uses === 'oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6' && step.with?.['bun-version'] === '1.4.5')) errors.push(`${gateName}/${id}: required pinned Bun runtime missing`);
      if (!(job?.steps ?? []).some(step => step.uses?.startsWith('actions/checkout@'))) errors.push(`${gateName}/${id}: immutable checkout missing`);
    }
    const manifest = JSON.parse(fs.readFileSync(new URL('../parity/router-features.json', import.meta.url), 'utf8'));
    if (!(gate.jobs?.parity?.['timeout-minutes'] * 60_000 >= parityCheckBudgets(manifest, '/router').ciParityMs)) errors.push(`${gateName}/parity: deadline cannot contain all four bounded checker calls and acceptance overhead`);
    const aggregate = gate.jobs?.complete;
    if (!aggregate || JSON.stringify([...dependencies(aggregate)].sort()) !== JSON.stringify([...STAGES].sort()) || aggregate.if !== '${{ always() }}' || aggregate['continue-on-error']) errors.push(`${gateName}/complete: must depend on every JavaScript stage`);
    const aggregateSteps = aggregate?.steps ?? [];
    const assertion = aggregateSteps[0];
    if (aggregateSteps.length !== 1 || assertion?.env?.STAGE_RESULTS !== '${{ toJSON(needs) }}' || Object.hasOwn(assertion ?? {}, 'if') || assertion?.['continue-on-error'] || normalizeProgram(assertion?.run) !== aggregateVerifier) errors.push(`${gateName}/complete: must reject skipped, cancelled or failed stages with the unconditional reviewed program`);
    if (Object.keys(gate.jobs ?? {}).some(id => ![...STAGES, 'complete'].includes(id))) errors.push(`${gateName}: unreviewed gate job`);
  }
  for(const name of [...DRAFT_SUPPLEMENTS,'release.yml'])if(!documents.has(name))errors.push(`${name}: missing reviewed required workflow`);
  const scopeEnabled = documents.has(SCOPE_WORKFLOW);
  if (scopeEnabled && !auditScopeWorkflow(documents.get(SCOPE_WORKFLOW))) errors.push(`${SCOPE_WORKFLOW}: exact read-only Git scope workflow required`);
  if (scopeEnabled && !auditSecretScan(documents.get(SECRET_SCAN_WORKFLOW))) errors.push(`${SECRET_SCAN_WORKFLOW}: exact independent history scan required`);
  if (scopeEnabled) for (const name of scopedWorkflows) {
    if (!documents.has(name)) errors.push(`${name}: missing reviewed required workflow`);
  }
  for (const [name, workflow] of documents) {
    if (name === gateName) continue;
    if (name === SCOPE_WORKFLOW || scopeEnabled && name === SECRET_SCAN_WORKFLOW) continue;
    if (['release-dockerhub.yml', 'release-recovery.yml'].includes(name)) {
      if (!auditReleaseHelper(name, workflow)) errors.push(`${name}: reviewed release helper boundary changed`);
      continue;
    }
    if (!workflow.jobs || !Object.keys(workflow.jobs).length) { errors.push(`${name}: jobs missing`); continue; }
    const prConcurrency = auditPrConcurrency(name, workflow);
    if (prConcurrency === false) {
      errors.push(`${name}: reviewed PR cancel-in-progress policy must retain queued runs outside pull requests`);
    } else if (prConcurrency === undefined) {
      if (!workflow.concurrency?.group || workflow.concurrency?.['cancel-in-progress'] !== false) errors.push(`${name}: Rust workflows must set cancel-in-progress: false`);
      if (Object.hasOwn(workflow.on ?? {}, 'push') && workflow.concurrency?.queue !== 'max' &&
          !workflow.concurrency?.group?.includes('${{ github.run_id }}')) {
        errors.push(`${name}: push runs must use a run-specific concurrency group or retain queued runs`);
      }
    }
    const js = workflow.jobs.javascript;
    const draftSupplement=draftSupplementNames.has(name);
    const scoped = scopeEnabled && scopedWorkflows.includes(name);
    const grouped = scoped && Object.hasOwn(groupedPullRequests, name);
    const standaloneBenchmark = scoped && name === 'benchmarks.yml';
    if (scoped && !auditPrScope(name, workflow)) errors.push(`${name}: exact shared PR scope entry points required`);
    if (scoped && (!usesScope(name, workflow.jobs) || ['pull_request', 'push', 'merge_group'].some(event => {
      const trigger = workflow.on?.[event];
      return trigger && (Object.hasOwn(trigger, 'paths') || Object.hasOwn(trigger, 'paths-ignore'));
    }))) errors.push(`${name}: exact complete-diff scope caller and unfiltered workflow triggers required`);
    if(draftSupplement)auditDraftSupplement(name,workflow,errors,scoped);
    const gateCondition = scoped ? auditScopedGate(name, js) :
      !js?.needs && (draftSupplement ? js?.if === DRAFT_SUPPLEMENT_CONDITION : !Object.hasOwn(js ?? {}, 'if'));
    if (!js || js.uses !== './.github/workflows/javascript-first.yml' || js.with?.sha !== '${{ github.sha }}' || !gateCondition || js['continue-on-error'] || js.strategy) errors.push(`${name}/javascript: ${scoped ? 'exact scope-selected' : draftSupplement ? 'exact fixed-nine draft-selected' : 'unconditional'} same-SHA reusable gate missing`);
    for (const [id, job] of Object.entries(workflow.jobs)) {
      if (scopeEnabled && job.uses === './.github/workflows/benchmarks.yml') errors.push(`${name}/${id}: benchmarks must run independently on main`);
      if (id === 'javascript' || scoped && id === 'scope' && usesScope(name, workflow.jobs) ||
          scoped && isPrProfileJob(name, id, job) || isCiObserverJob(name, id, job)) continue;
      if (Object.hasOwn(job, 'continue-on-error') && job['continue-on-error'] !== false) errors.push(`${name}/${id}: gated verification must not ignore failures`);
      for (const step of job.steps ?? []) if (Object.hasOwn(step, 'continue-on-error') && step['continue-on-error'] !== false) errors.push(`${name}/${id}: gated verification step must not ignore failures`);
      if (job.concurrency?.['cancel-in-progress'] !== undefined && job.concurrency['cancel-in-progress'] !== false) errors.push(`${name}/${id}: job cancellation bypass`);
      const guardedJob = grouped || standaloneBenchmark ? groupedJobGuarded(name, id, job) :
        dependencies(job).includes('javascript') && guarded(job.if, 'javascript');
      if (!guardedJob) errors.push(`${name}/${id}: explicit JavaScript success dependency missing`);
      if (job.uses === './.github/workflows/javascript-first.yml') {
        const expected = name === 'release.yml' && id === 'release-javascript' ? ['resolve-release-source', '${{ needs.resolve-release-source.outputs.sha }}'] : name === 'benchmarks.yml' && id === 'base-javascript' ? ['resolve-base', '${{ needs.resolve-base.outputs.sha }}'] : null;
        if (!expected || !dependencies(job).includes(expected[0]) || job.with?.sha !== expected[1] || job['continue-on-error'] || job.strategy) errors.push(`${name}/${id}: unreviewed dynamic SHA gate`);
      }
      for (const step of job.steps ?? []) {
        if (!step.uses?.startsWith('actions/checkout@')) continue;
        const ref = step.with?.ref;
        if (ref === undefined || ref === '${{ github.sha }}') continue;
        if (name === 'release.yml' && ref === '${{ needs.resolve-release-source.outputs.sha }}' && dependencies(job).includes('release-javascript') && nestedGuard(job.if, 'javascript', 'release-javascript')) continue;
        errors.push(`${name}/${id}: checkout source lacks an exact-SHA JavaScript gate`);
      }
      const shell = (job.steps ?? []).map(step => step.run ?? '').join('\n');
      const reviewedBenchmarkGuard = standaloneBenchmark ? guardedJob :
        dependencies(job).includes('base-javascript') && job.if === "needs.javascript.result == 'success' && (needs.base-javascript.result == 'success')";
      if (/git\s+(?:checkout|switch|worktree\s+add)/.test(shell) && !(name === 'benchmarks.yml' && id === 'compare' && reviewedBenchmarkGuard && (job.steps ?? []).some(step => step.env?.BASE_REF === '${{ needs.resolve-base.outputs.sha }}'))) errors.push(`${name}/${id}: mutable shell source change lacks a reviewed SHA gate`);
      if (job.uses && !job.uses.startsWith('./.github/workflows/')) errors.push(`${name}/${id}: external reusable workflow needs an audited local wrapper`);
      if (job.uses?.startsWith('./.github/workflows/') && !documents.has(path.basename(job.uses))) errors.push(`${name}/${id}: missing local reusable workflow`);
    }
  }
  return errors;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const directory = path.resolve(process.argv[2] ?? '.github/workflows');
  const sources = Object.fromEntries(fs.readdirSync(directory).filter(name => /\.ya?ml$/.test(name)).map(name => [name, fs.readFileSync(path.join(directory, name), 'utf8')]));
  const errors = auditWorkflows(sources);
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  else console.log(`JavaScript-first gate verified in ${Object.keys(sources).length} workflows.`);
}
