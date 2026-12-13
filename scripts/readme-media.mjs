// Records the README media from the Vue 3 playground and the demo server: `npm run media`.
// Needs Node 22 (global WebSocket), Google Chrome (or Chromium) and ffmpeg on PATH; CHROME=/path/to/chrome picks
// another browser. Writes docs/media/collections.gif and PNG screenshots. Seeds demo collections and environments
// through the demo server's HTTP API first. Only demo data is shown: no project URLs, no real headers or tokens.
// Based on vue-graphql-explorer's scripts/readme-media.mjs (same Chrome DevTools protocol helper).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'docs', 'media');
const app = join(root, 'playground', 'vue3');
const SERVER_PORT = 4198;
const APP_PORT = 5198;
const CDP_PORT = 9334;
const WIDTH = 1280;
const HEIGHT = 800;
const FPS = 12;

const work = mkdtempSync(join(tmpdir(), 'readme-media-'));
const children = [];
let current = null; // page being recorded, for the failure screenshot
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function stop() {
  const running = children.filter(child => child.exitCode === null && child.signalCode === null);
  children.length = 0;
  await Promise.all(running.map(child => new Promise(resolve => child.once('exit', resolve).kill())));
  // Chrome's helper processes can still write to the profile for a moment after the browser exits.
  await sleep(500);
  try {
    rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    console.warn(`Could not remove ${work}`);
  }
}
process.on('SIGINT', () => stop().then(() => process.exit(130)));

function requireTool(cmd) {
  if (spawnSync(cmd, ['-version'], { stdio: 'ignore' }).error) throw new Error(`${cmd} not found on PATH.`);
}

async function waitForHttp(url, timeout = 30000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return res;
    } catch {
      // not up yet
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function start(cmd, args, opts = {}) {
  const child = spawn(cmd, args, { stdio: 'ignore', ...opts });
  children.push(child);
  return child;
}

// --- Chrome DevTools protocol -------------------------------------------------------------------------------

class Page {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', event => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params);
      }
    });
  }

  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  async eval(fn, ...args) {
    const expression = `(${fn})(...${JSON.stringify(args)})`;
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  // Centre of the smallest visible element under `scope` whose own text is `text` (or of `scope` itself).
  async locate(scope, text, timeout = 5000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const box = await this.eval(
        (scope, text) => {
          const visible = el => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
          };
          const scopes = [...document.querySelectorAll(scope)].filter(visible);
          let el = null;
          if (text === null) el = scopes[0];
          else {
            for (const s of scopes) {
              const hits = [...s.querySelectorAll('*')].filter(
                e => visible(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim() === text),
              );
              if (hits.length) {
                el = hits[0];
                break;
              }
            }
          }
          if (!el) return null;
          el.scrollIntoView({ block: 'nearest' });
          const r = el.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        },
        scope,
        text,
      );
      if (box) return box;
      await sleep(100);
    }
    throw new Error(`Not found: ${scope} ${text ?? ''}`);
  }

  // Moves the fake cursor to (x, y) in small steps, so the GIF shows where the click goes.
  async moveTo(x, y) {
    const from = this.cursor ?? { x: WIDTH / 2, y: HEIGHT / 2 };
    const steps = 10;
    for (let i = 1; i <= steps; i++) {
      const cx = from.x + ((x - from.x) * i) / steps;
      const cy = from.y + ((y - from.y) * i) / steps;
      await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx, y: cy });
      await this.eval(
        (x, y) => {
          const c = document.getElementById('__cursor');
          c.style.transform = `translate(${x}px, ${y}px)`;
        },
        cx,
        cy,
      );
      await sleep(25);
    }
    this.cursor = { x, y };
  }

  async click(scope, text = null) {
    const { x, y } = await this.locate(scope, text);
    await this.moveTo(x, y);
    await this.eval(() => document.getElementById('__cursor').classList.add('down'));
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await sleep(120);
    await this.eval(() => document.getElementById('__cursor').classList.remove('down'));
    await sleep(350);
  }

  // Types like a person: one character at a time.
  async type(text, delay = 70) {
    for (const ch of text) {
      await this.send('Input.insertText', { text: ch });
      await sleep(delay);
    }
  }

  async key(key, code, keyCode, modifiers = 0) {
    const base = { key, code, windowsVirtualKeyCode: keyCode, modifiers };
    await this.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    await sleep(150);
  }

  async shot(name) {
    await this.eval(() => (document.getElementById('__cursor').style.display = 'none'));
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(out, name), Buffer.from(data, 'base64'));
    await this.eval(() => (document.getElementById('__cursor').style.display = ''));
    console.log(`  docs/media/${name}`);
  }
}

const CURSOR = `
  const c = document.createElement('div');
  c.id = '__cursor';
  c.style.cssText = 'position:fixed;left:-9px;top:-9px;width:18px;height:18px;border-radius:50%;' +
    'background:rgba(225,0,152,.35);border:2px solid #e10098;z-index:2147483647;pointer-events:none;' +
    'transform:translate(${WIDTH / 2}px,${HEIGHT / 2}px);transition:background .1s';
  const s = document.createElement('style');
  s.textContent = '#__cursor.down{background:rgba(225,0,152,.8)}';
  document.head.append(s);
  document.body.append(c);
`;

// A fresh page with empty storage, so every run starts from the same state.
async function openPage(browserWs) {
  const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`, { method: 'PUT' });
  const target = await res.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const page = new Page(ws);
  page.browserWs = browserWs;
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: HEIGHT,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  return page;
}

async function load(page) {
  const loaded = new Promise(resolve => page.on('Page.loadEventFired', resolve));
  await page.send('Page.navigate', { url: `http://localhost:${APP_PORT}/` });
  await loaded;
  await page.eval(() => localStorage.clear());
  const reloaded = new Promise(resolve => page.on('Page.loadEventFired', resolve));
  await page.send('Page.reload', { ignoreCache: true });
  await reloaded;
  await page.send('Runtime.evaluate', { expression: CURSOR });
  await page.locate('.graphiql-query-editor', null, 15000);
  // The schema loads after the first paint; the explorer button works once it is there.
  await sleep(1200);
  page.cursor = null;
}

// Replaces the query editor content.
async function setQuery(page, text) {
  await page.click('.graphiql-query-editor .se-textarea');
  await page.key('a', 'KeyA', 65, 2);
  await page.send('Input.insertText', { text });
  await sleep(300);
}

// --- Demo data -------------------------------------------------------------------------------------------------

const request = (query, extra = {}) => ({
  query,
  variables: '',
  headers: '',
  operationName: null,
  description: '',
  ...extra,
});

const COLLECTIONS = [
  {
    kind: 'collection',
    name: 'Bookshop API',
    children: [
      {
        kind: 'folder',
        name: 'Auth',
        children: [
          {
            kind: 'request',
            name: 'Login',
            request: request(
              'mutation Login($name: String!) {\n  login(name: $name, password: "demo") {\n    token\n    user {\n      name\n    }\n  }\n}\n',
              {
                variables: '{\n  "name": "{{user}}"\n}',
                captures: [{ variable: 'token', path: 'data.login.token', secret: true }],
              },
            ),
          },
          {
            kind: 'request',
            name: 'Me',
            request: request('query Me {\n  me {\n    name\n  }\n}\n', {
              headers: '{\n  "Authorization": "Bearer {{token}}"\n}',
            }),
          },
        ],
      },
      {
        kind: 'folder',
        name: 'Books',
        children: [
          {
            kind: 'request',
            name: 'All books',
            request: request('query Books {\n  books {\n    id\n    title\n    author\n    year\n  }\n}\n'),
          },
          {
            kind: 'request',
            name: 'Books by author',
            request: request(
              'query BooksByAuthor($author: String) {\n  books(author: $author) {\n    title\n    year\n  }\n}\n',
              {
                variables: '{\n  "author": "Martin Fowler"\n}',
              },
            ),
          },
          {
            kind: 'request',
            name: 'Add book',
            request: request(
              'mutation AddBook {\n  addBook(title: "Working Effectively with Legacy Code", author: "Michael Feathers", year: 2004) {\n    id\n    title\n  }\n}\n',
            ),
          },
        ],
      },
    ],
  },
  {
    kind: 'collection',
    name: 'Diagnostics',
    children: [
      { kind: 'request', name: 'Request headers', request: request('query RequestHeaders {\n  requestHeaders\n}\n') },
    ],
  },
];

const ENVIRONMENTS = [
  {
    name: 'Development',
    variables: [
      { key: 'user', value: 'ann', secret: false },
      { key: 'token', value: '', secret: true },
    ],
  },
  { name: 'Staging', variables: [{ key: 'user', value: 'sam', secret: false }] },
];

async function api(path, body) {
  const res = await fetch(`http://localhost:${SERVER_PORT}/collections${path}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

async function seed() {
  const [workspace] = await api('/workspaces');
  await api('/import', { workspaceId: workspace.id, collections: COLLECTIONS });
  for (const env of ENVIRONMENTS) await api('/environments', { workspaceId: workspace.id, ...env });
}

// A Postman collection for the import scene.
const POSTMAN = JSON.stringify(
  {
    info: { name: 'Orders (Postman)', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    item: [
      {
        name: 'Orders',
        item: [
          {
            name: 'Sign in',
            event: [
              {
                listen: 'test',
                script: { exec: ['pm.environment.set("token", pm.response.json().data.login.token);'] },
              },
            ],
            request: {
              method: 'POST',
              header: [{ key: 'X-Api-Key', value: 'demo-key' }],
              url: '{{base}}/graphql',
              body: {
                mode: 'graphql',
                graphql: { query: 'mutation { login(name: "ann", password: "demo") { token } }' },
              },
            },
          },
          {
            name: 'Open orders',
            request: {
              method: 'POST',
              header: [{ key: 'Authorization', value: 'Bearer {{token}}' }],
              url: '{{base}}/graphql',
              body: { mode: 'graphql', graphql: { query: '{ books { id title } }' } },
            },
          },
          { name: 'Health check', request: { method: 'GET', url: '{{base}}/health' } },
        ],
      },
    ],
  },
  null,
  2,
);

// --- Helpers for the panel -------------------------------------------------------------------------------------

const TREE = 'section[aria-label="API"]';
const ENV = 'section[aria-label="Environment"]';
const dialog = title => `.graphiql-dialog[aria-label="${title}"]`;

async function openPanel(page) {
  await page.click('[aria-label="Collections"]');
  await page.locate(TREE, null, 8000);
  await sleep(400);
}

// Opens the collection and folders on the way, then the request.
async function openRequest(page, path) {
  for (const name of path) {
    await page.click(TREE, name);
    await sleep(250);
  }
}

async function waitFor(page, fn, arg, timeout = 8000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await page.eval(fn, arg)) return;
    await sleep(100);
  }
  throw new Error(`Timed out: ${fn}`);
}

const hasNotice = text => [...document.querySelectorAll('.graphiql-notice')].some(n => n.textContent.includes(text));
const responseHas = text => (document.querySelector('.graphiql-response textarea')?.value ?? '').includes(text);

// --- Scenes ---------------------------------------------------------------------------------------------------

async function recordHero(page) {
  const frames = join(work, 'frames');
  mkdirSync(frames);
  let n = 0;
  let last = null;
  page.on('Page.screencastFrame', ({ data, sessionId }) => {
    last = data;
    page.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  // Sample the latest frame at a fixed rate, so the GIF keeps real time even when Chrome sends no new frame.
  const timer = setInterval(() => {
    if (last) writeFileSync(join(frames, `${String(n++).padStart(5, '0')}.jpg`), Buffer.from(last, 'base64'));
  }, 1000 / FPS);
  await page.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: WIDTH, maxHeight: HEIGHT });

  await sleep(800);
  await openPanel(page);
  await page.click(ENV, 'Development');
  await openRequest(page, ['Bookshop API', 'Auth', 'Login']);
  await sleep(600);
  await page.click('.execute-btn');
  await waitFor(page, hasNotice, 'Stored');
  await sleep(1600);
  await page.click(TREE, 'Me');
  await sleep(600);
  await page.click('.execute-btn');
  await waitFor(page, responseHas, '"ann"');
  await sleep(1500);
  await openRequest(page, ['Books', 'Books by author']);
  await sleep(500);
  await page.click('.execute-btn');
  await waitFor(page, responseHas, 'Refactoring');
  await sleep(2000);

  clearInterval(timer);
  await page.send('Page.stopScreencast');

  const palette = join(work, 'palette.png');
  const input = ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(frames, '%05d.jpg')];
  const run = args => {
    const r = spawnSync('ffmpeg', args, { stdio: 'inherit' });
    if (r.status !== 0) throw new Error('ffmpeg failed');
  };
  run([...input, '-vf', 'scale=960:-1:flags=lanczos,palettegen=stats_mode=diff', palette]);
  run([
    ...input,
    '-i',
    palette,
    '-lavfi',
    'scale=960:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle',
    join(out, 'collections.gif'),
  ]);
  console.log(`  docs/media/collections.gif (${n} frames)`);
}

async function shotCollections(page) {
  await openPanel(page);
  await openRequest(page, ['Bookshop API', 'Auth']);
  await openRequest(page, ['Books', 'Books by author']);
  await page.click('.execute-btn');
  await waitFor(page, responseHas, 'Refactoring');
  await sleep(500);
  await page.shot('collections.png');
}

async function shotSave(page) {
  await openPanel(page);
  await openRequest(page, ['Bookshop API']);
  await setQuery(page, 'query NewArrivals {\n  books {\n    title\n    year\n  }\n}\n');
  // A literal credential header: the dialog says it is not saved.
  await page.click('.graphiql-editor-tools', 'Headers');
  await page.click('textarea[name="json"]');
  await page.send('Input.insertText', { text: '{"X-Api-Key": "demo-key"}' });
  await sleep(300);
  await page.click('.graphiql-query-editor .se-textarea');
  await page.key('s', 'KeyS', 83, 2);
  await page.locate(dialog('Save request'), null);
  await page.click(`${dialog('Save request')} input`);
  await page.key('a', 'KeyA', 65, 2);
  await page.type('New arrivals', 40);
  await sleep(500);
  await page.shot('save.png');
}

async function shotEnvironments(page) {
  await openPanel(page);
  await page.click(ENV, 'Development');
  await page.click('[aria-label="Edit Development"]');
  await page.locate(dialog('Environments'), null);
  await sleep(500);
  await page.shot('environments.png');
}

async function shotRules(page) {
  await openPanel(page);
  await page.click(ENV, 'Development');
  await openRequest(page, ['Bookshop API', 'Auth', 'Login']);
  await page.click('.execute-btn');
  await waitFor(page, hasNotice, 'Stored');
  await page.click('[aria-label="Post-response: store values in the environment"]');
  await page.locate(dialog('Post-response'), null);
  await sleep(500);
  await page.shot('rules.png');
}

async function shotImport(page) {
  await openPanel(page);
  await page.click('[aria-label="Import"]');
  await page.click(`${dialog('Import')} textarea`);
  await page.send('Input.insertText', { text: POSTMAN });
  await page.eval(sel => (document.querySelector(sel).scrollTop = 0), `${dialog('Import')} textarea`);
  await sleep(600);
  await page.shot('import.png');
}

// --- Main -----------------------------------------------------------------------------------------------------

const chrome =
  process.env.CHROME ??
  ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].find(
    c => !spawnSync(c, ['--version'], { stdio: 'ignore' }).error,
  );

try {
  if (typeof WebSocket !== 'function') throw new Error('Needs Node 22 or later (global WebSocket).');
  if (!chrome) throw new Error('Chrome not found. Set CHROME=/path/to/chrome.');
  requireTool('ffmpeg');
  if (!existsSync(join(root, 'dist', 'server', 'index.js'))) throw new Error('Run `npm run build` first.');
  if (!existsSync(join(app, 'node_modules'))) throw new Error('Run `npm install` in playground/vue3 first.');
  mkdirSync(out, { recursive: true });

  start(process.execPath, [join(root, 'playground', 'server', 'index.mjs')], {
    env: { ...process.env, PORT: String(SERVER_PORT), GX_DATABASE_URL: 'sqlite::memory:' },
  });
  start(
    process.execPath,
    [join(app, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(APP_PORT), '--strictPort'],
    { cwd: app, env: { ...process.env, DEMO_SERVER: `http://localhost:${SERVER_PORT}` } },
  );
  start(chrome, [
    '--headless=new',
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${join(work, 'chrome')}`,
    `--window-size=${WIDTH},${HEIGHT}`,
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--font-render-hinting=none',
    'about:blank',
  ]);
  await waitForHttp(`http://localhost:${SERVER_PORT}/collections/workspaces`);
  await waitForHttp(`http://localhost:${APP_PORT}/`);
  const version = await (await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`)).json();
  await seed();

  console.log('Recording docs/media:');
  for (const scene of [recordHero, shotCollections, shotSave, shotEnvironments, shotRules, shotImport]) {
    const page = await openPage(version.webSocketDebuggerUrl);
    current = page;
    await load(page);
    await scene(page);
    page.ws.close();
    current = null;
  }
  await stop();
} catch (error) {
  console.error(error.message);
  if (current) {
    // Shows the page state at the failure, to fix a selector after a UI change.
    const shot = await current.send('Page.captureScreenshot', { format: 'png' }).catch(() => null);
    if (shot) {
      writeFileSync(join(tmpdir(), 'readme-media-failure.png'), Buffer.from(shot.data, 'base64'));
      console.error(`Page at the failure: ${join(tmpdir(), 'readme-media-failure.png')}`);
    }
  }
  await stop();
  process.exit(1);
}
