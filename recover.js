import { constants } from 'node:fs';
import { open, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { openBackup } from './backup-browser.js';

const usage = 'Uso: node recover.js --input arquivo.enc --output arquivo.json';
const maxBytes = 4_500_000;

function paths(args) {
  if (args.length !== 4) return null;
  const options = new Map();
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i], path = args[i + 1];
    if (!['--input', '--output'].includes(name) || options.has(name) ||
        typeof path !== 'string' || !path.trim() || path.startsWith('-') || path.includes('\0')) return null;
    options.set(name, resolve(path));
  }
  const input = options.get('--input'), output = options.get('--output');
  return input === output ? null : { input, output };
}

async function readEnvelope(path) {
  const handle = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK || 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size < 1 || stat.size > maxBytes) throw new Error();
    const chunks = [];
    let length = 0;
    for await (const chunk of handle.createReadStream({autoClose: false})) {
      length += chunk.length;
      if (length > maxBytes) throw new Error();
      chunks.push(chunk);
    }
    if (length !== stat.size) throw new Error();
    return new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(chunks));
  } finally { await handle.close(); }
}

function recoveredJSON(data) {
  const { version, tenant, planId, fingerprint, original, summary, createdAt } = data;
  if (version !== 2 || tenant !== 'godoyimoveispiracaia.com.br' ||
      typeof planId !== 'string' || !planId || typeof fingerprint !== 'string' || !fingerprint ||
      !(original === null || (typeof original === 'object' && !Array.isArray(original))) ||
      !summary || typeof summary !== 'object' || Array.isArray(summary) || !createdAt) throw new Error();
  // Never export the approval proof or unexpected envelope metadata.
  return JSON.stringify({version, tenant, planId, fingerprint, original, summary, createdAt},
    (key, value) => key === 'proof' ? undefined : value, 2) + '\n';
}

async function saveNew(path, json) {
  const file = await open(path, 'wx', 0o600);
  try {
    try {
      await file.writeFile(json, 'utf8');
      await file.sync();
    } finally { await file.close(); }
  } catch (error) {
    await unlink(path).catch(() => {});
    throw error;
  }
  if (process.platform !== 'win32') {
    const dir = await open(dirname(path), 'r');
    try { await dir.sync(); } finally { await dir.close(); }
  }
}

export async function runRecovery(args, env, decrypt = openBackup, report = console.error) {
  const files = paths(args);
  if (!files) { report(usage); return 2; }
  const key = env.ADMIN_API_KEY;
  if (typeof key !== 'string' || key.length < 32 || !key.trim()) {
    report('Defina ADMIN_API_KEY no ambiente com a chave usada ao criar a cópia.');
    return 2;
  }
  let json;
  try {
    const encrypted = await readEnvelope(files.input);
    json = recoveredJSON(await decrypt(encrypted, key));
  } catch {
    report('Não foi possível ler ou autenticar a cópia com a chave fornecida.');
    return 1;
  }
  try {
    await saveNew(files.output, json);
  } catch {
    report('Falha ao salvar a recuperação. Confira as permissões e use um destino novo.');
    return 1;
  }
  report('Cópia recuperada localmente. Proteja o JSON, que contém dados privados em texto aberto.');
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exitCode = await runRecovery(process.argv.slice(2), process.env);
}
