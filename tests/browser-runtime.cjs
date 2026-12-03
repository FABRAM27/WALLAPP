const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require(process.env.WALLAPP_PLAYWRIGHT || 'playwright');

const browser = process.env.WALLAPP_TEST_BROWSER || process.env.WALLAPP_EDGE
  || (process.platform === 'win32' ? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' : '/usr/bin/chromium');

async function startPackage(root, port, version, {waitForPreviousBind = false} = {}) {
  const deadline = Date.now() + 70000;
  while (true) {
    try {
      return await launchPackage(root, port, version);
    } catch (error) {
      // Old exclusive Mono sockets can hold the upgrade origin briefly after exit.
      if (!waitForPreviousBind || error.code !== 'WALLAPP_PORT_BUSY' || Date.now() >= deadline) throw error;
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }
}

async function launchPackage(root, port, version) {
  const origin = `http://127.0.0.1:${port}/`;
  const launcher = path.join(root, 'Start Wallapp.exe');
  const runtime = process.env.WALLAPP_TEST_RUNTIME;
  const args = ['--test-server', String(port)];
  const server = spawn(runtime || launcher, runtime ? [launcher, ...args] : args, {windowsHide: true});
  let launchError, diagnostics = '';
  server.on('error', error => { launchError = error; });
  server.stderr.on('data', chunk => { diagnostics += chunk; });
  async function stop() {
    if (server.exitCode !== null || server.signalCode || launchError) return;
    const closed = once(server, 'close');
    server.kill();
    await closed;
  }
  try {
    for (let attempt = 0; attempt < 50; attempt++) {
      if (launchError) throw launchError;
      if (server.exitCode !== null) {
        const error = new Error(`Test launcher exited with code ${server.exitCode}${diagnostics ? `: ${diagnostics.trim()}` : ''}`);
        if (server.exitCode === 3) error.code = 'WALLAPP_PORT_BUSY';
        throw error;
      }
      const response = await fetch(new URL('wallapp-instance', origin)).catch(() => null);
      if (response?.ok) {
        assert.equal(await response.text(), `Wallapp-local-${version}`);
        return {origin, stop};
      }
      await new Promise(resolve => setTimeout(resolve, 125));
    }
    throw new Error(`Wallapp ${version} did not start at ${origin}`);
  } catch (error) {
    await stop();
    throw error;
  }
}

async function openBrowser(profile, origin, date) {
  const context = await chromium.launchPersistentContext(profile, {
    headless: true,
    executablePath: browser,
    serviceWorkers: 'block',
    args: ['--disable-background-networking', '--no-first-run', '--no-proxy-server'],
  });
  const outside = [], errors = [];
  let page;
  try {
    // Block external connections before navigating, including from a cold profile.
    await context.route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith(origin)) return route.continue();
      outside.push(url);
      return route.abort();
    });
    // Exercise the standard browser download flow without opening an OS dialog.
    await context.addInitScript(() => {
      Object.defineProperty(window, 'showSaveFilePicker', {value: undefined});
    });
    page = context.pages()[0] || await context.newPage();
    if (date) await page.clock.setFixedTime(date);
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    await page.goto(origin);
    await page.getByRole('heading', {name: 'Financial overview'}).waitFor();
    return {context, page, outside, errors};
  } catch (error) {
    if (page && !page.isClosed()) {
      const body = await page.locator('body').innerText({timeout: 1000}).catch(() => '');
      console.error(`Wallapp failed to open at ${origin}`, {body, errors, outside});
    }
    await context.close();
    throw error;
  }
}

async function verifyServedAssets(packageRoot, origin) {
  const app = path.join(packageRoot, 'app');
  const files = await fs.readdir(app);
  for (const name of files) {
    const response = await fetch(new URL(name === 'index.html' ? '/' : name, origin));
    assert.equal(response.status, 200, name);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff', name);
    assert.match(response.headers.get('content-security-policy'), /connect-src 'self'/, name);
    if (name.endsWith('.js')) assert.match(response.headers.get('content-type'), /javascript/, name);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), await fs.readFile(path.join(app, name)), name);
  }
  return files.length;
}

module.exports = {browser, startPackage, openBrowser, verifyServedAssets};
