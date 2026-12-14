// End-to-end tests of the generated GitHub Pages site, including real service
// worker installs and updates. No GitHub access or existing profile is needed.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {chromium} = require(process.env.WALLAPP_PLAYWRIGHT || 'playwright');

const project = '/WALLAPP/';
const artifact = process.env.WALLAPP_PAGES_DIR;
const initial = artifact ? process.env.WALLAPP_PAGES_SHA : 'a'.repeat(40);
if (artifact) assert.match(initial, /^[a-f0-9]{40}$/, 'Set WALLAPP_PAGES_SHA to the staged Git commit');
const broken = 'b'.repeat(40), upgrade = 'c'.repeat(40);
const marker = 'SyntheticWallet72';
const mime = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
};

function build(tmp, revision) {
  const dir = path.join(tmp, revision);
  execFileSync('python3', ['scripts/build_pages.py', '--output', dir, '--build', revision],
    {cwd: path.join(__dirname, '..'), stdio: 'inherit'});
  return readSite(dir);
}

function readSite(dir) {
  return new Map(fs.readdirSync(dir).map(name => [name, fs.readFileSync(path.join(dir, name))]));
}

const click = (page, action, id) => page.locator(`[data-action="${action}"]${id ? `[data-id="${id}"]` : ''}`).first().click();
const field = (page, name) => page.locator(`dialog [name="${name}"]`);
const submit = (page, name) => page.getByRole('dialog').getByRole('button', {name, exact: true}).click();

async function save(page, name = 'Save') {
  await submit(page, name);
  await page.locator('dialog').waitFor({state: 'hidden'});
}

async function ledger(page) {
  return page.evaluate(async () => {
    const query = new URL(document.querySelector('script[src^="ui.js"]').src).search;
    const {transaction} = await import('./store.js' + query);
    return (await transaction(null, null)).data;
  });
}

async function checkRelease(page, sha, status) {
  await page.getByRole('heading', {name: 'Financial overview'}).waitFor();
  assert.ok((await page.locator('#release-version').textContent()).includes(sha.slice(0, 12)));
  if (status) await page.waitForFunction(text => document.querySelector('#release-status').textContent.includes(text), status);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow');
}

async function draft(page, concept, amount, income = false) {
  await click(page, 'newMove');
  if (income) {
    await field(page, 'type').selectOption('In');
    await field(page, 'to').selectOption({label: marker});
  }
  await field(page, 'concept').fill(concept);
  await field(page, 'amount').fill(amount);
}

async function offlineFinance(page, tmp) {
  await click(page, 'forecastSettings');
  await field(page, 'value').fill('17');
  await save(page, 'Apply');
  await draft(page, 'Offline groceries', '25.000');
  await save(page);
  await draft(page, 'Offline deposit', '50.000', true);
  await save(page);

  await click(page, 'go', 'Obligations');
  await click(page, 'schedule', 'debt');
  await field(page, 'concept').fill('Test loan');
  await field(page, 'principal').fill('100.000');
  await field(page, 'em').fill('1');
  await save(page, 'Review and save');
  await page.getByRole('heading', {name: 'Test loan'}).waitFor();
  await click(page, 'go', 'Obligations');
  for (const [tab, kind] of [['Recurring Payments', 'bill'], ['Planned', 'plan']]) {
    await click(page, 'tab', tab);
    await click(page, 'schedule', kind);
    await field(page, 'concept').fill('Test ' + kind);
    await field(page, 'amount').fill('2.000');
    await save(page, 'Save schedule');
  }

  await click(page, 'go', 'Movements');
  await page.getByText('Offline groceries', {exact: true}).waitFor();
  await click(page, 'go', 'Data & Settings');
  const [file] = await Promise.all([page.waitForEvent('download'), click(page, 'export')]);
  const backup = path.join(tmp, 'synthetic.wallapp.json');
  await file.saveAs(backup);
  const {payload} = JSON.parse(fs.readFileSync(backup, 'utf8'));
  assert.equal(payload.controls.current, '22500000');
  assert.equal(payload.controls.debt, '10000000');
  assert.equal(payload.counts.schedules, 3);
  assert.equal(payload.ledger.preferences.forecast.value, 17);
  assert.deepEqual(payload.ledger, await ledger(page));

  // Check that restoring really replaces a different ledger state.
  await click(page, 'go', 'Home');
  await draft(page, 'Temporary debit', '5.000');
  await save(page);
  assert.equal((await ledger(page)).moves.length, 3);
  await click(page, 'go', 'Data & Settings');
  await click(page, 'import');
  await field(page, 'file').setInputFiles(backup);
  await submit(page, 'Inspect backup');
  await save(page, 'Replace this ledger');
  assert.deepEqual(await ledger(page), payload.ledger);
}

async function run() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wallapp-pages-'));
  const errors = [];
  let base, context, site, online = true;
  const server = http.createServer((req, res) => {
    if (!online) return res.destroy();
    const url = new URL(req.url, 'http://localhost');
    // This separate same-origin page observes activation without keeping a client open.
    if (url.pathname === '/observer') return res.end('<!doctype html><title>Observer</title>');
    const name = url.pathname.slice(project.length) || 'index.html';
    if (!url.pathname.startsWith(project) || !site.has(name) || req.method !== 'GET'
        || JSON.stringify([req.url, req.headers]).includes(marker)) {
      errors.push('Unexpected network request: ' + req.method + ' ' + req.url);
      return res.writeHead(404).end();
    }
    res.writeHead(200, {'Content-Type': mime[path.extname(name)], 'Cache-Control': 'no-store'});
    res.end(site.get(name));
  });

  async function launch(mobile = false) {
    context = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
      executablePath: process.env.WALLAPP_TEST_BROWSER || '/usr/bin/chromium',
      args: ['--disable-background-networking', '--no-proxy-server'],
      offline: !online, headless: true,
      ...(mobile && {isMobile: true, hasTouch: true, viewport: {width: 360, height: 760}}),
    });
    context.setDefaultTimeout(12000);
    context.on('weberror', event => errors.push(event.error().message));
    await context.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      const allowed = (url.href.startsWith(base) || url.href === new URL('/observer', base).href)
        && (!url.search || /^\?build=[a-f0-9]{40,64}$/.test(url.search));
      if (allowed && req.method() === 'GET' && !req.url().includes(marker)) return route.continue();
      errors.push('Unexpected destination: ' + req.url());
      return route.abort();
    });
    await context.addInitScript(() => Object.defineProperty(window, 'showSaveFilePicker', {value: undefined}));
    const page = context.pages()[0];
    page.on('dialog', dialog => dialog.accept());
    const response = await page.goto(base);
    if (!online) assert.ok(response.fromServiceWorker(), 'Offline navigation did not use the service worker');
    return page;
  }

  try {
    site = artifact ? readSite(artifact) : build(tmp, initial);
    const corrupt = build(tmp, broken), next = build(tmp, upgrade);
    corrupt.set('style.css', Buffer.concat([corrupt.get('style.css'), Buffer.from('/* corrupt */')]));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port + project;
    const desktop = await launch();
    await checkRelease(desktop, initial, 'Offline ready');
    assert.equal(await desktop.evaluate(async () => (await navigator.serviceWorker.ready).scope), base);
    await click(desktop, 'editAccount');
    await field(desktop, 'name').fill(marker);
    await field(desktop, 'opening').fill('200.000');
    await save(desktop);
    const original = await ledger(desktop);
    await context.close();

    online = false;
    const page = await launch();
    await checkRelease(page, initial);
    assert.deepEqual(await ledger(page), original);
    await offlineFinance(page, tmp);

    // A valid HTTP response with incorrect bytes must not replace a working cache.
    site = corrupt;
    online = true;
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      reg.addEventListener('updatefound', () => { window.candidate = reg.installing; }, {once: true});
    });
    await context.setOffline(false);
    await page.waitForFunction(() => window.candidate?.state === 'redundant');
    assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.ready).waiting === null), true);
    online = false;
    await context.setOffline(true);
    assert.ok((await page.reload()).fromServiceWorker());
    await checkRelease(page, initial);

    await draft(page, 'In progress', '3.000');
    site = next;
    online = true;
    await context.setOffline(false);
    await page.waitForFunction(() => document.querySelector('#release-status').textContent.includes('Update ready'));
    assert.equal(await field(page, 'concept').inputValue(), 'In progress');
    await save(page);
    const saved = await ledger(page);
    assert.equal(saved.moves.length, 3);
    const sibling = await context.newPage();
    await sibling.goto(base);
    await checkRelease(sibling, initial, 'Update ready');
    await page.close();
    await sibling.goto(new URL('/observer', base).href);
    await sibling.waitForFunction(async scope => {
      const reg = await navigator.serviceWorker.getRegistration(scope);
      return !reg.waiting && reg.active?.state === 'activated';
    }, base);
    await context.close();

    online = false;
    const mobile = await launch(true);
    await checkRelease(mobile, upgrade);
    assert.deepEqual(await ledger(mobile), saved);
    const manifest = await mobile.evaluate(async () => {
      const url = document.querySelector('link[rel="manifest"]').href;
      const data = await (await fetch(url)).json();
      const sizes = [];
      for (const icon of data.icons) {
        const image = new Image();
        image.src = new URL(icon.src, url);
        await image.decode();
        sizes.push(image.naturalWidth + 'x' + image.naturalHeight);
      }
      return {start: new URL(data.start_url, url).href, scope: new URL(data.scope, url).href, sizes};
    });
    assert.equal(manifest.start, base);
    assert.equal(manifest.scope, base);
    assert.ok(manifest.sizes.includes('192x192') && manifest.sizes.includes('512x512'));
    await mobile.getByRole('button', {name: 'Open menu'}).tap();
    await click(mobile, 'go', 'Movements');
    await mobile.getByText('In progress', {exact: true}).waitFor();
    await mobile.setViewportSize({width: 760, height: 360});
    await mobile.getByRole('button', {name: 'Open menu'}).tap();
    await mobile.locator('#release summary').tap();
    await mobile.getByRole('button', {name: 'Check for updates'}).tap();
    await mobile.getByText('Reconnect to check for updates.').waitFor();
    await click(mobile, 'go', 'Data & Settings');
    await mobile.getByRole('button', {name: 'Export full backup'}).waitFor();
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Landscape overflow');
    const cached = await mobile.evaluate(async secret => {
      const paths = [];
      for (const key of await caches.keys()) {
        const cache = await caches.open(key);
        for (const req of await cache.keys()) {
          if ((await (await cache.match(req)).text()).includes(secret)) throw Error('User data in app cache');
          paths.push(new URL(req.url).pathname);
        }
      }
      return paths;
    }, marker);
    assert.ok(cached.length > 0);
    for (const url of cached) assert.ok(url.startsWith(project) && site.has(url.slice(project.length) || 'index.html'), url);
    assert.deepEqual(errors, []);
    console.log('PASS Pages: scoped assets, offline cold starts, financial workflows, backup round trip, corrupt update rejection, safe multi-tab upgrade, ledger retention, mobile navigation and local requests.');
  } catch (error) {
    for (const tab of context?.pages() || []) {
      const state = await tab.evaluate(() => ({
        release: document.querySelector('#release-version')?.textContent,
        status: document.querySelector('#release-status')?.textContent,
        validation: document.querySelector('#error')?.textContent,
      })).catch(() => null);
      console.error('Page state at failure', tab.url(), state);
    }
    throw error;
  } finally {
    await context?.close();
    server.close();
    fs.rmSync(tmp, {recursive: true, force: true});
    if (errors.length) console.error(errors);
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
