// Signs each macOS update .zip with our Ed25519 key into <name>.zip.sig (base64), for the app to check (ADR-040).
// `UPDATE_SIGNING_KEY=<private key PEM> node scripts/sign-update.mjs <zip...>`.
import { sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Writes `<path>.sig` and returns its path. */
export function signFile(path, privateKeyPem) {
  const signature = sign(null, readFileSync(path), privateKeyPem).toString('base64');
  writeFileSync(`${path}.sig`, `${signature}\n`);
  return `${path}.sig`;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const key = process.env.UPDATE_SIGNING_KEY;
  const zips = process.argv.slice(2);
  if (!key || zips.length === 0) {
    console.error('usage: UPDATE_SIGNING_KEY=<PEM> sign-update.mjs <zip...>');
    process.exit(1);
  }
  for (const zip of zips) console.log(`signed ${signFile(zip, key)}`);
}
