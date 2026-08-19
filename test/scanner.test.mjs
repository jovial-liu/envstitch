import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { analyze } from '../src/scanner.mjs';
import { initExample } from '../src/initializer.mjs';

async function fixture(files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'envstitch-'));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
  }
  return dir;
}

test('finds variables missing from the example contract', async () => {
  const dir = await fixture({
    'src/app.ts': "const url = process.env.API_URL; const mode = import.meta.env.APP_MODE;",
    '.env.example': 'API_URL=https://example.com\n'
  });
  const report = await analyze(dir);
  assert.equal(report.findings.some((item) => item.type === 'missing' && item.name === 'APP_MODE'), true);
});

test('reports unused declarations and committed-looking secrets', async () => {
  const dir = await fixture({
    'src/app.js': 'console.log(process.env.API_URL)',
    '.env.example': 'API_URL=http://localhost\nOLD_FLAG=false\n',
    '.env': 'API_URL=http://localhost\nSTRIPE_SECRET_KEY=sk_live_123456\n'
  });
  const report = await analyze(dir);
  assert.equal(report.findings.some((item) => item.type === 'unused' && item.name === 'OLD_FLAG'), true);
  assert.equal(report.findings.some((item) => item.type === 'secret' && item.name === 'STRIPE_SECRET_KEY'), true);
});

test('supports wildcard ignores', async () => {
  const dir = await fixture({ 'src/app.ts': 'process.env.TEST_VALUE', '.env.example': '' });
  const report = await analyze(dir, { ignores: ['TEST_*'] });
  assert.equal(report.findings.length, 0);
});

test('generates a safe example without copying local values', async () => {
  const dir = await fixture({
    'src/server.ts': 'const db = process.env.DATABASE_URL; const token = process.env.API_TOKEN;',
    '.env': 'DATABASE_URL=postgres://real-user:real-password@db/app\nAPI_TOKEN=super-secret\n'
  });
  const result = await initExample(dir);
  assert.deepEqual(result.added, ['API_TOKEN', 'DATABASE_URL']);
  const example = await fs.readFile(path.join(dir, '.env.example'), 'utf8');
  assert.match(example, /API_TOKEN=\n/);
  assert.match(example, /DATABASE_URL=\n/);
  assert.doesNotMatch(example, /super-secret|real-password/);
});

test('extends an existing example and is idempotent', async () => {
  const dir = await fixture({
    'src/app.ts': 'process.env.PORT; process.env.NEW_FLAG;',
    '.env.example': 'PORT=3000\n'
  });
  const first = await initExample(dir);
  const second = await initExample(dir);
  assert.deepEqual(first.added, ['NEW_FLAG']);
  assert.deepEqual(second.added, []);
});

test('discovers common environment access patterns across languages', async () => {
  const dir = await fixture({
    'app.py': 'db = os.getenv("PY_DATABASE_URL")\n',
    'main.go': 'port := os.Getenv("GO_PORT")\n',
    'worker.rb': 'token = ENV.fetch("RB_TOKEN")\n',
    'Main.java': 'var key = System.getenv("JAVA_KEY");\n',
    'lib.rs': 'let mode = std::env::var!("RUST_MODE");\n',
    '.env.example': 'PY_DATABASE_URL=\nGO_PORT=\nRB_TOKEN=\nJAVA_KEY=\nRUST_MODE=\n'
  });
  const report = await analyze(dir);
  assert.equal(report.summary.used, 5);
  assert.equal(report.findings.filter((item) => item.type === 'missing').length, 0);
});

test('applies checked-in project configuration', async () => {
  const dir = await fixture({
    'src/app.ts': 'process.env.PUBLIC_VALUE; process.env.TEST_VALUE;',
    '.env.example': 'PUBLIC_VALUE=\n',
    '.envstitch.json': JSON.stringify({ required: ['RUNTIME_ONLY'], ignore: ['TEST_*'] })
  });
  const report = await analyze(dir);
  assert.equal(report.findings.some((item) => item.type === 'required' && item.name === 'RUNTIME_ONLY'), true);
  assert.equal(report.findings.some((item) => item.name === 'TEST_VALUE'), false);
});

test('init respects config and supports dry-run', async () => {
  const dir = await fixture({
    'src/app.ts': 'process.env.PUBLIC_VALUE; process.env.TEST_VALUE;',
    '.envstitch.json': JSON.stringify({ required: ['RUNTIME_ONLY'], ignore: ['TEST_*'] })
  });
  const result = await initExample(dir, '.env.example', { dryRun: true });
  assert.deepEqual(result.added, ['PUBLIC_VALUE', 'RUNTIME_ONLY']);
  await assert.rejects(fs.readFile(path.join(dir, '.env.example')));
});

test('finds variables referenced by infrastructure files', async () => {
  const dir = await fixture({
    'docker-compose.yml': 'services:\n  app:\n    image: app:${IMAGE_TAG}\n    environment:\n      DATABASE_URL: ${DATABASE_URL}\n',
    Dockerfile: 'ARG BUILD_VERSION\nRUN echo "$BUILD_VERSION"\n',
    '.github/workflows/deploy.yml': 'jobs:\n  deploy:\n    steps:\n      - run: deploy\n        env:\n          TOKEN: ${{ secrets.DEPLOY_TOKEN }}\n',
    '.env.example': 'IMAGE_TAG=\nDATABASE_URL=\nBUILD_VERSION=\nDEPLOY_TOKEN=\n'
  });
  const report = await analyze(dir);
  assert.equal(report.summary.used, 4);
  assert.equal(report.findings.filter((item) => item.type === 'missing').length, 0);
});
