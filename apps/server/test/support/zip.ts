import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ZipFile } from 'yazl';

const dirs: string[] = [];
export const removeZips = () => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
};

export const MANIFEST = {
  format: 1,
  kind: 'backup',
  campaignId: 'c-1',
  campaignName: 'One',
  schemaVersion: 3,
  appVersion: '0.9.0',
  createdAt: '2026-11-23T15:00:00.000Z',
};

/** Writes a zip. yazl refuses unsafe names, so each is written as a same-length stand-in and patched in the bytes. */
export async function zipOf(
  entries: Record<string, string>,
  { manifest = MANIFEST as object | null, symlink = '' } = {},
): Promise<{ zip: string; destination: string; dir: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'innboard-archive-'));
  dirs.push(dir);
  const file = new ZipFile();
  const patches: Array<[string, string]> = [];
  if (manifest) file.addBuffer(Buffer.from(JSON.stringify(manifest)), 'manifest.json');
  Object.entries(entries).forEach(([name, text], index) => {
    const standIn = String.fromCharCode(65 + index).repeat(Buffer.byteLength(name));
    patches.push([standIn, name]);
    file.addBuffer(Buffer.from(text), standIn);
  });
  if (symlink) file.addBuffer(Buffer.from('/etc/hosts'), symlink, { mode: 0o120777 });
  file.end();
  const chunks: Buffer[] = [];
  for await (const chunk of file.outputStream) chunks.push(chunk as Buffer);
  let bytes = Buffer.concat(chunks).toString('latin1');
  for (const [standIn, name] of patches)
    bytes = bytes.replaceAll(standIn, Buffer.from(name).toString('latin1'));
  const zip = join(dir, 'archive.zip');
  writeFileSync(zip, bytes, 'latin1');
  return { zip, destination: join(dir, 'out'), dir };
}
