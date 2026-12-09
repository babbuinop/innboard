// Development: Vite serves the renderer with hot reload, tsup builds the main process, Electron opens it.
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const DEV_URL = 'http://localhost:5173';
const children = [];

function run(command, args, options = {}) {
  const child = spawn(command, args, { stdio: 'inherit', ...options });
  children.push(child);
  return child;
}

function shutdown(code = 0) {
  for (const child of children) child.kill();
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

/** Electron does not download its binary on install; fetch it the first time. */
function electronPath() {
  try {
    return require('electron');
  } catch {
    console.log('Downloading the Electron binary (first run only)…');
    const result = spawnSync(process.execPath, [require.resolve('electron/install.js')], {
      stdio: 'inherit',
    });
    if (result.status !== 0) throw new Error('The Electron binary could not be downloaded.');
    delete require.cache[require.resolve('electron')];
    return require('electron');
  }
}

async function waitFor(url, attempts = 100) {
  for (let i = 0; i < attempts; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`${url} did not come up.`);
}

const electron = electronPath();
const vite = run('vite', []);
vite.on('exit', (code) => shutdown(code ?? 1));
await waitFor(`${DEV_URL}/gm/`);

const build = spawnSync('tsup', [], { stdio: 'inherit' });
if (build.status !== 0) shutdown(build.status ?? 1);

// What **Try the demo campaign** copies, rebuilt each time so it never goes stale.
const demo = spawnSync(
  process.execPath,
  ['--import', 'tsx', 'scripts/demo-exports.mts', 'apps/desktop/dist/demo'],
  { stdio: 'inherit', cwd: new URL('../../../', import.meta.url) },
);
if (demo.status !== 0) shutdown(demo.status ?? 1);

const app = run(electron, ['.'], { env: { ...process.env, VITE_DEV_SERVER_URL: DEV_URL } });
app.on('exit', (code) => shutdown(code ?? 0));
