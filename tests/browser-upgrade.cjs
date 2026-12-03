const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {browser, startPackage, openBrowser} = require('./browser-runtime.cjs');

const previous = process.env.WALLAPP_TEST_PREVIOUS;
const current = process.env.WALLAPP_TEST_PACKAGE;
const port = Number(process.env.WALLAPP_TEST_PORT || 48721);
const comparisonDate = new Date('2027-01-03T17:00:00Z');
const expected = {
  current: '46000000',
  real: '42115121',
  debt: '96151393',
  undefined: '-1000000',
};
const upgradedControls = {
  ...expected,
  upcoming: '23884879',
  overdue: '0',
  cashAfterCommitments: '22115121',
};

let page;
const button = (action, id) => page.locator(`[data-action="${action}"]${id ? `[data-id="${id}"]` : ''}`).first();
const act = (action, id) => button(action, id).click();
const form = key => page.locator(`dialog [name="${key}"]`);
const fill = (key, value) => form(key).fill(value);
const select = (key, value) => form(key).selectOption(value);
const choice = (key, label) => form(key).selectOption({label});
const dialogButton = name => page.getByRole('dialog').getByRole('button', {name, exact: true});

async function save(name) {
  await dialogButton(name).click();
  try {
    await page.locator('dialog').waitFor({state: 'hidden', timeout: 4500});
  } catch (error) {
    throw new Error(`${name}: ${await page.locator('#error').innerText()}`, {cause: error});
  }
}

async function addAccount(name, opening, kind) {
  await act('editAccount');
  await fill('name', name);
  await fill('opening', opening);
  await fill('date', '2026-01-01');
  await select('kind', kind);
  await save('Save');
}

async function addMovement(type, concept, value, date, from, to) {
  await act('newMove');
  await select('type', type);
  await fill('amount', value);
  await fill('date', date);
  if (from) await choice('from', from);
  if (to) await choice('to', to);
  await fill('concept', concept);
  await save('Save');
}

async function plan(type, concept, value, date, account) {
  await act('schedule', 'plan');
  await select('type', type);
  await fill('concept', concept);
  await fill('amount', value);
  await fill('date', date);
  await choice(type === 'In' ? 'to' : 'from', account);
  await save('Save schedule');
}

async function seedPrevious() {
  await addAccount('Wallet', '200.000', 'Cash');
  await act('go', 'Accounts & Cash');
  await addAccount('Bank', '300.000', 'Account');
  await act('go', 'Movements');
  await addMovement('Out', 'Ordinary expense', '30.000', '2027-01-02', 'Wallet');
  await addMovement('Out', 'Unassigned expense', '10.000', '2027-01-02', 'Undefined · unassigned');
  await addMovement('Self', 'Transfer between wallets', '20.000', '2027-01-03', 'Bank', 'Wallet');

  await act('go', 'Obligations');
  await act('tab', 'Planned');
  await plan('In', 'Expected salary', '200.000', '2027-01-23', 'Bank');
  await plan('Out', 'January charge', '100.000', '2027-01-08', 'Wallet');
  await plan('Out', 'Plan kept in recovery', '8.000', '2027-01-20', 'Wallet');
  await page.locator('.row').filter({hasText: 'Plan kept in recovery'}).getByRole('button', {name: 'Details'}).click();
  await act('delete');
  await save('Confirm deletion');
  await act('tab', 'Recurring Payments');
  await act('schedule', 'bill');
  await fill('concept', 'Monthly parking');
  await fill('amount', '50.000');
  await fill('date', '2027-01-23');
  await choice('from', 'Wallet');
  await save('Save schedule');

  await act('tab', 'Obligations');
  await act('schedule', 'debt');
  await fill('concept', 'Motorcycle loan');
  await fill('principal', '1.000.000');
  await fill('em', '1');
  await fill('firstDate', '2026-11-03');
  await fill('effective', '2026-10-03');
  await fill('prior', '2');
  await save('Review and save');
  await page.getByRole('heading', {name: 'Motorcycle loan'}).waitFor();

  await act('go', 'Obligations');
  await act('schedule', 'debt');
  await select('method', 'manual');
  await fill('concept', 'Manual contract');
  await fill('principal', '100.000');
  await fill('count', '1');
  await fill('firstDate', '2027-03-03');
  await fill('manual', '120.000');
  await save('Review and save');
  await page.getByRole('heading', {name: 'Manual contract'}).waitFor();
}

async function exportBackup(location) {
  await act('go', 'Data & Settings');
  const [download] = await Promise.all([page.waitForEvent('download'), act('export')]);
  await download.saveAs(location);
  return JSON.parse(await fs.readFile(location, 'utf8')).payload;
}

async function restoreBackup(location) {
  await act('go', 'Data & Settings');
  await act('import');
  await form('file').setInputFiles(location);
  await dialogButton('Inspect backup').click();
  await save('Replace this ledger');
  await page.getByRole('heading', {name: 'Financial overview'}).waitFor();
}

function comparable(payload) {
  return {
    id: payload.ledger.id,
    controls: Object.fromEntries(Object.keys(expected).map(key => [key, payload.controls[key]])),
    counts: Object.fromEntries(['accounts', 'moves', 'schedules', 'overrides', 'links', 'bin']
      .map(key => [key, payload.counts[key]])),
    openingHistory: payload.ledger.moves.filter(move => move.cashEffect === 'opening'),
  };
}

async function usePackage(location, version, profile, run) {
  const server = await startPackage(location, port, version, {waitForPreviousBind: version !== '0.2.0'});
  let view;
  try {
    view = await openBrowser(profile, server.origin, comparisonDate);
    page = view.page;
    await run();
    assert.deepEqual(view.outside, []);
    assert.deepEqual(view.errors, []);
  } catch (error) {
    if (view) console.error(await page.locator('body').innerText());
    throw error;
  } finally {
    try {
      await view?.context.close();
    } finally {
      await server.stop();
    }
  }
}

async function main() {
  assert.ok(previous, 'Set WALLAPP_TEST_PREVIOUS to the extracted 0.2.0 package.');
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'wallapp-upgrade-'));
  const profile = path.join(workspace, 'profile');
  const originalFile = path.join(workspace, 'original.json');
  const upgradedFile = path.join(workspace, 'upgraded.json');
  const restoredFile = path.join(workspace, 'restored.json');
  const invalidFile = path.join(workspace, 'invalid.json');
  let original, upgraded;
  try {
    await usePackage(previous, '0.2.0', profile, async () => {
      await seedPrevious();
      original = await exportBackup(originalFile);
      assert.equal(original.schemaVersion, 2);
      assert.equal(original.comparisonDate, '2027-01-03');
      assert.deepEqual(original.controls, expected);
      assert.equal(original.ledger.moves.filter(move => move.cashEffect === 'opening').length, 2);
      assert.equal(original.counts.bin, 1);
    });
    console.log(`${path.basename(browser)} prior package controls at ${original.comparisonDate}`, original.controls);
    if (!current) return;

    await usePackage(current, '0.3.1', profile, async () => {
      upgraded = await exportBackup(upgradedFile);
      assert.equal(upgraded.schemaVersion, 3);
      assert.deepEqual(upgraded.controls, upgradedControls);
      assert.deepEqual(comparable(upgraded), comparable(original));
      await restoreBackup(originalFile);
      const restored = await exportBackup(restoredFile);
      assert.deepEqual(comparable(restored), comparable(original));
      for (let repeat = 0; repeat < 2; repeat++) {
        await restoreBackup(upgradedFile);
        const roundTrip = await exportBackup(restoredFile);
        assert.deepEqual(roundTrip.ledger, upgraded.ledger);
        assert.deepEqual(roundTrip.controls, upgradedControls);
      }

      const damaged = (await fs.readFile(upgradedFile, 'utf8')).slice(0, -20);
      await fs.writeFile(invalidFile, damaged);
      await act('import');
      await form('file').setInputFiles(invalidFile);
      await dialogButton('Inspect backup').click();
      await page.waitForFunction(() => document.querySelector('#error').textContent.trim());
      assert.equal(await dialogButton('Replace this ledger').count(), 0);
      await dialogButton('Close').click();
      assert.deepEqual((await exportBackup(restoredFile)).ledger, upgraded.ledger);
    });
    console.log(`PASS ${path.basename(browser)} packaged same-origin upgrade, v2 restore, repeated v3 restore and truncated backup rejection with external requests blocked.`);
  } finally {
    await fs.rm(workspace, {recursive: true, force: true});
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
