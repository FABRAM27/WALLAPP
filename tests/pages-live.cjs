// Use a fresh, empty profile for each check. Never submit data to the hosted site.
const assert = require('node:assert/strict');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require(process.env.WALLAPP_PLAYWRIGHT || 'playwright');
const sha = process.argv[2];
assert.match(sha, /^[0-9a-f]{40}$/);
const site = process.argv[3] || 'https://fabram27.github.io/WALLAPP/';
assert.match(site, /^(https:\/\/fabram27\.github\.io|http:\/\/127\.0\.0\.1:\d+)\/WALLAPP\/$/);

async function verify(browser, mobile) {
  const context = await browser.newContext(mobile
    ? {isMobile: true, hasTouch: true, viewport: {width: 375, height: 720}} : {});
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => console.error(error.message));
    page.on('requestfailed', req => console.error(req.url(), req.failure()?.errorText));
    const response = await page.goto(site);
    assert.equal(response.status(), 200);
    assert.equal(page.url(), site);
    await page.locator('script[src="ui.js?build=' + sha + '"]').waitFor({state: 'attached'});
    const home = page.getByRole('heading', {name: 'Financial overview'});
    await home.waitFor();
    await page.waitForFunction(() => document.querySelector('#release-status')?.textContent === 'Offline ready');
    assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.ready).scope), site);
    await context.setOffline(true);
    assert.ok((await page.reload()).fromServiceWorker());
    await home.waitFor();
    const version = await page.locator('#release-version').textContent();
    assert.ok(version.includes(sha.slice(0, 12)));
    if (mobile) await page.getByRole('button', {name: 'Open menu'}).tap();
    await page.getByRole('button', {name: 'Data & Settings', exact: true}).click();
    await page.getByRole('heading', {name: 'Data & backup'}).waitFor();
    console.log('PASS', mobile ? 'mobile emulation' : 'desktop', site, sha, 'online + offline');
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch({executablePath: process.env.WALLAPP_TEST_BROWSER || '/usr/bin/chromium'});
  try {
    // Allow the Pages CDN to converge. A successful deploy alone is insufficient.
    const deadline = Date.now() + (process.env.GITHUB_ACTIONS ? 8 * 60 * 1000 : 0);
    for (;;) {
      try {
        await verify(browser, false);
        await verify(browser, true);
        return;
      } catch (error) {
        if (Date.now() >= deadline) throw error;
        console.warn('Waiting for the published build:', error.message);
        await delay(15000);
      }
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
