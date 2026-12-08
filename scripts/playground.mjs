// Starts a playground from the repository root: `npm run playground` (Vue 3) or `npm run playground:vue2`.
// Installs the playground's packages and builds dist/ when they are missing, starts the demo server
// (skipped when VITE_PROXY_TARGET points at another server), then runs the playground's Vite dev server.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const which = process.argv[2] ?? 'vue3';
if (which !== 'vue3' && which !== 'vue2') {
  console.error(`Unknown playground "${which}". Use vue3 or vue2.`);
  process.exit(1);
}
const app = join(root, 'playground', which);
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function run(args, cwd) {
  const result = spawnSync(npm, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (!existsSync(join(root, 'dist', which, 'index.js'))) {
  console.log('dist/ is missing, building the library first.');
  run(['run', 'build'], root);
}
if (!existsSync(join(app, 'node_modules'))) {
  console.log(`Installing playground/${which} packages.`);
  run(['install'], app);
}

// True when something already listens on the demo server's port, such as an earlier `npm run playground:server`.
function portInUse(port) {
  return new Promise(resolve => {
    const socket = connect(port, 'localhost');
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

const children = [];
// The demo server always runs: it serves /collections even when VITE_PROXY_TARGET sends /graphql elsewhere.
if (process.env.VITE_PROXY_TARGET) console.log(`GraphQL from ${process.env.VITE_PROXY_TARGET}.`);
if (await portInUse(4100)) {
  console.log('Port 4100 is in use, reusing the server already running there.');
} else {
  children.push(spawn(process.execPath, [join(root, 'playground', 'server', 'index.mjs')], { stdio: 'inherit' }));
}
// Vite runs as a direct child, not through `npm run dev`: killing npm would leave Vite running.
// --force rebuilds Vite's dependency cache on every start. The installed vue-graphql-explorer build can change
// without a version bump (local builds), and a stale cache then serves old JS whose scoped style ids no longer
// match the new style.css, which breaks the layout.
const vite = join(app, 'node_modules', 'vite', 'bin', 'vite.js');
children.push(spawn(process.execPath, [vite, '--force'], { cwd: app, stdio: 'inherit' }));

function stop(code) {
  for (const child of children) if (child.exitCode === null) child.kill();
  process.exit(code);
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
for (const child of children) child.on('exit', code => stop(code ?? 0));
