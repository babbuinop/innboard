import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { signFile } from './sign-update.mjs';

test('the signature file verifies against the public key, and not after a change', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sign-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const zip = join(dir, 'InnBoard-arm64.zip');
  writeFileSync(zip, 'bytes');
  const signature = Buffer.from(
    readFileSync(signFile(zip, privateKey.export({ type: 'pkcs8', format: 'pem' })), 'utf8').trim(),
    'base64',
  );
  assert.ok(verify(null, Buffer.from('bytes'), publicKey, signature));
  assert.ok(!verify(null, Buffer.from('bytez'), publicKey, signature));
});
