/** Regression tests: automatic startup cannot seed data, even with stale Render variables. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

test('Docker entrypoint always runs migrations + server, never seed, regardless of flags', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'barid-no-seed-'));
  try {
    const log = path.join(dir, 'invocations.txt');
    const fakeNode = path.join(dir, 'node');
    fs.writeFileSync(fakeNode, '#!/bin/sh\nprintf "%s\\n" "$1" >> "$TEST_NODE_LOG"\n', { mode: 0o755 });
    const result = spawnSync('/bin/sh', [path.join(root, 'docker-entrypoint.sh')], {
      encoding: 'utf8',
      env: { ...process.env, PATH: dir + ':' + process.env.PATH, TEST_NODE_LOG: log,
        RUN_SEED: 'true', SEED_DEMO: 'true', NODE_ENV: 'production' },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'),
      ['dist/db/migrate.js', 'dist/index.js']);
    assert.match(result.stdout, /automatic seeding is disabled/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('seed script refuses production and requires explicit local manual authorization', () => {
  const seed = fs.readFileSync(path.join(root, 'src/db/seed.ts'), 'utf8');
  assert.match(seed, /process\.env\.NODE_ENV === 'production'/);
  assert.match(seed, /process\.env\.RENDER_SERVICE_ID/);
  assert.match(seed, /process\.env\.ALLOW_MANUAL_SEED !== 'true'/);
});

test('core role migration does not insert business, demo people, projects or tickets', () => {
  const migration = fs.readFileSync(path.join(root, 'migrations/030_core_roles_no_seed.sql'), 'utf8');
  assert.match(migration, /INSERT INTO roles/);
  assert.doesNotMatch(migration, /INSERT INTO\s+(companies|users|tickets|projects|tasks)/i);
});
