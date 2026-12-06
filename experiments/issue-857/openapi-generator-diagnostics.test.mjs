import assert from 'node:assert/strict';
import test from 'node:test';
import { isGeneratorFailure } from '../../scripts/ci/check-openapi-generator-log.mjs';

const beta = '[main] WARN  o.o.codegen.DefaultCodegen - OpenAPI 3.1 support is still in beta. To report an issue related to 3.1 spec, please kindly open an issue in the Github repo: https://github.com/openAPITools/openapi-generator.';

test('preserves the known OpenAPI 3.1 notice and model advice', () => {
  assert.equal(isGeneratorFailure(`\x1b[33m${beta}\x1b[0m`), false);
  assert.equal(isGeneratorFailure('Unused model: BudgetEntry'), false);
});

test('fails on unexpected warnings and errors even when the tool exits zero', () => {
  assert.equal(isGeneratorFailure('[main] WARN  o.o.codegen.DefaultCodegen - Unexpected schema diagnostic'), true);
  assert.equal(isGeneratorFailure('[worker] ERROR o.o.codegen.TemplateManager - Template rendering failed'), true);
  assert.equal(isGeneratorFailure('Type mixed not handled properly in setParameterExampleValue'), true);
  assert.equal(isGeneratorFailure('Failed to get the schema name: null'), true);
  assert.equal(isGeneratorFailure('string (reserved word) cannot be used as model name'), true);
});
