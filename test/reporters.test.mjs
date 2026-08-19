import test from 'node:test';
import assert from 'node:assert/strict';
import { renderSarif } from '../src/reporters.mjs';

test('renders findings as GitHub-compatible SARIF', () => {
  const sarif = JSON.parse(renderSarif({
    findings: [{ type: 'missing', severity: 'error', name: 'DATABASE_URL', file: 'src/db.ts', line: 4, message: 'Missing from .env.example' }]
  }));
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].results[0].ruleId, 'missing');
  assert.equal(sarif.runs[0].results[0].locations[0].physicalLocation.region.startLine, 4);
});
