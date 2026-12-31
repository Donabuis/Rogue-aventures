/**
 * Browser test harness. Serves ./dist on an ephemeral port and drives the game in headless Chromium.
 * Usage:  const { launch } = require('./harness.cjs');
 *         const t = await launch({ query: 'autostart=1&seed=7' });
 *         await t.ready(); await t.shot('name'); await t.close();
 * Options: query, viewport, and settings (user settings to start with). Tests of input, windows and rules pass
 * FAST: real keyboard and mouse input is read once per frame, and on the software renderer full quality draws
 * only a few frames per second.
 * Build first: `npm run build`. Screenshots go to tests/e2e/out/.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('Playwright is not installed. Install it with: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}

const ROOT = path.resolve(__dirname, '..', '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(__dirname, 'out');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };

function serve() {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(path.join(DIST, 'index.html'))) return reject(new Error('dist/index.html missing: run `npm run build` first'));
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const file = path.normalize(path.join(DIST, urlPath === '/' ? 'index.html' : urlPath));
      if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404);
        return res.end('not found');
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/` }));
  });
}

/** Settings for tests that are not about the picture. */
const FAST = { quality: 'low', viewDistance: 5 };

/** Give the pages of a browser context user settings to start with. Whatever the game saves later wins, also after a reload. */
const startWith = (context, settings) => context.addInitScript((values) => {
  const key = 'rogue-aventures:settings';
  try {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(values));
  } catch {}
}, settings);

async function launch(opts = {}) {
  const { server, url } = await serve();
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  if (opts.settings) await startWith(context, opts.settings);
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.stack || e}`));
  await page.goto(url + (opts.query ? `?${opts.query}` : ''));
  fs.mkdirSync(OUT, { recursive: true });
  const t = {
    page,
    browser,
    url,
    errors,
    /** Wait until a game is running with terrain loaded around the player. */
    async ready(timeout = 90000) {
      await page.waitForFunction(() => window.__dbg && window.__dbg.ready(), null, { timeout });
    },
    /** Evaluate a function in the page. `window.__client.game` is the Game. */
    eval: (fn, arg) => page.evaluate(fn, arg),
    /** Let the game run in real time. Use this (not step) after real keyboard or mouse input: input is read once per rendered frame. */
    wait: (ms) => page.waitForTimeout(ms),
    /** Run n simulation ticks immediately (independent of frame rate), then let a frame render. Input pressed through Playwright is NOT seen by these ticks. */
    async step(n) {
      await page.evaluate((k) => window.__dbg.step(k), n);
      await page.waitForTimeout(120);
    },
    async shot(name) {
      const file = path.join(OUT, `${name}.png`);
      await page.screenshot({ path: file });
      return file;
    },
    /** Errors from the page console plus errors the game caught itself. */
    async allErrors() {
      const inPage = await page.evaluate(() => (window.__dbg ? window.__dbg.errors : []));
      return [...errors, ...inPage.map((e) => `window: ${e}`)];
    },
    async close() {
      await browser.close();
      await new Promise((r) => server.close(r));
    },
  };
  return t;
}

module.exports = { launch, startWith, OUT, FAST };
