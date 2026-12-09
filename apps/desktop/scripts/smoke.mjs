import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Runs the real app hidden, in a folder of its own, and removes that folder only after Electron has fully
 * exited: Chromium writes its caches while it shuts down, so a clean-up from inside the app would be too early.
 * The person's real data folder is never read or written.
 *
 * It runs the app twice on the same folder (ADR-030): the first run starts on the campaign library with no campaign,
 * makes one and prepares it; the second starts the app again and expects that campaign open, with its content, then
 * makes a demo copy.
 */
const userData = mkdtempSync(join(tmpdir(), 'innboard-smoke-'));
// INNBOARD_SMOKE_APP is a packaged app's executable, to run that instead of the built folder.
const packaged = process.env.INNBOARD_SMOKE_APP || null;
const electron = packaged ?? createRequire(import.meta.url)('electron');

let child = null;
const finish = (code) => {
  // Windows: a Chromium child may still hold a file for a moment after the app exits.
  rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  process.exit(code);
};
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child?.kill(signal));

const run = (extra) =>
  new Promise((resolve) => {
    child = spawn(electron, [...(packaged ? [] : ['.']), '--smoke-test', ...extra], {
      stdio: 'inherit',
      env: { ...process.env, INNBOARD_USER_DATA: userData },
    });
    child.on('exit', (code) => resolve(code ?? 1));
    child.on('error', () => resolve(1));
  });

const first = await run([]);
if (first !== 0) finish(first);
finish(await run(['--smoke-restart']));
