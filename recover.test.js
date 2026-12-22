import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sealBackup } from './property-backup.js';
import { runRecovery } from './recover.js';

const env = {ADMIN_API_KEY: 'synthetic-only-key'.repeat(3)};
const sample = {
  version: 2, tenant: 'godoyimoveispiracaia.com.br', planId: 'a'.repeat(48),
  fingerprint: 'b'.repeat(64), createdAt: new Date().toISOString(),
  proof: 'e'.repeat(64), original: {nome: 'Nome Fictício'}, summary: {operation: 'status'}
};

async function fixture(t) {
  const folder = await mkdtemp(join(tmpdir(), 'recover-test-'));
  t.after(() => rm(folder, {recursive: true, force: true}));
  const input = join(folder, 'input.enc'), output = join(folder, 'output.json');
  await writeFile(input, 'synthetic-ciphertext');
  const args = ['--input', input, '--output', output], logs = [];
  const run = (decrypt, argv = args, environment = env) =>
    runRecovery(argv, environment, decrypt, message => logs.push(message));
  t.after(() => {
    for (const value of [folder, env.ADMIN_API_KEY, sample.proof, sample.original.nome, 'synthetic-ciphertext']) {
      assert.ok(!logs.join(' ').includes(value));
    }
  });
  return { folder, input, output, args, run };
}

test('exports original and summary without approval proof to a new private file', async t => {
  const {run, output} = await fixture(t);
  const {proof, ...expected} = sample;
  assert.equal(await run(async (encrypted, key) => {
    assert.equal(encrypted, 'synthetic-ciphertext');
    assert.equal(key, env.ADMIN_API_KEY);
    return {...sample, extra: 'ignored', summary: {...sample.summary, proof}};
  }), 0);
  assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), expected);
  if (process.platform !== 'win32') assert.equal((await stat(output)).mode & 0o777, 0o600);
});

test('supports creation backups with no previous property and reversed argument order', async t => {
  const {run, input, output} = await fixture(t);
  assert.equal(await run(async () => ({...sample, original: null, summary:{operation:'create'}}),
    ['--output', output, '--input', input]), 0);
  assert.equal(JSON.parse(await readFile(output, 'utf8')).original, null);
});

test('never overwrites an existing destination or input', async t => {
  const {run, input, output} = await fixture(t);
  await writeFile(output, 'preserve');
  assert.equal(await run(async () => sample), 1);
  assert.equal(await readFile(output, 'utf8'), 'preserve');
  assert.equal(await run(async () => sample, ['--input', input, '--output', input]), 2);
  assert.equal(await readFile(input, 'utf8'), 'synthetic-ciphertext');
});

test('rejects malformed arguments, extra secrets, missing key and short keys before decryption', async t => {
  const {run, folder, input, args} = await fixture(t);
  let called = false;
  const decrypt = async () => { called = true; return sample; };
  for (const argv of [[], args.slice(1), [...args, '--key', env.ADMIN_API_KEY],
    ['--input', input, '--input', 'other'], ['--key', env.ADMIN_API_KEY, '--input', input],
    ['--output', ' ', '--input', input], ['--output', '--input', '--input', input]]) {
    assert.equal(await run(decrypt, argv), 2);
  }
  for (const environment of [{}, {ADMIN_API_KEY:'x'.repeat(31)}, {ADMIN_API_KEY:' '.repeat(32)}]) {
    assert.equal(await run(decrypt, args, environment), 2);
  }
  assert.equal(called, false);
  assert.deepEqual(await readdir(folder), ['input.enc']);
});

test('invalid authentication, account, format or empty file leave no plaintext or sensitive logs', async t => {
  const {run, folder, input} = await fixture(t);
  assert.equal(await run(async () => {throw new Error(env.ADMIN_API_KEY);}), 1);
  for (const bad of [null, {...sample, tenant:'other'}, {...sample, version:1}, {...sample, original:undefined}]) {
    assert.equal(await run(async () => bad), 1);
  }
  await writeFile(input, '');
  assert.equal(await run(async () => sample), 1);
  assert.deepEqual(await readdir(folder), ['input.enc']);
});

test('offline CLI opens a genuine v2 backup only with the original key and intact ciphertext', async t => {
  const {folder, args, input, output} = await fixture(t);
  const backup = sealBackup(sample, env.ADMIN_API_KEY);
  const cli = fileURLToPath(new URL('./recover.js', import.meta.url));
  const invoke = (key, expected) => {
    const {status, stdout, stderr} = spawnSync(process.execPath, [cli, ...args],
      {encoding:'utf8', env:{ADMIN_API_KEY:key}});
    assert.equal(status, expected);
    assert.equal(stdout, '');
    for (const value of [folder, key, sample.proof, backup, sample.original.nome]) assert.ok(!stderr.includes(value));
  };
  await writeFile(input, backup);
  invoke('W'.repeat(32), 1);
  await writeFile(input, backup.slice(0,-3) + (backup.at(-3) === 'p' ? 'q' : 'p') + backup.slice(-2));
  invoke(env.ADMIN_API_KEY, 1);
  assert.deepEqual(await readdir(folder), ['input.enc']);
  await writeFile(input, backup);
  invoke(env.ADMIN_API_KEY, 0);
  const {proof, ...expected} = sample;
  assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), expected);
});
