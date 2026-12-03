const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {browser, openBrowser, startPackage} = require('./browser-runtime.cjs');

const root = process.env.WALLAPP_TEST_PACKAGE;
const port = Number(process.env.WALLAPP_TEST_PORT || 48723);
const date = new Date('2027-01-03T17:00:00Z');

async function run(view, scenario) {
  const {page} = view;
  const link = (action, id) => page.locator(`[data-action="${action}"]${id ? `[data-id="${id}"]` : ''}`).first();
  const act = (action, id) => link(action, id).click();
  const field = key => page.locator(`dialog [name="${key}"]`);
  const fill = (key, value) => field(key).fill(value);
  const dialogButton = name => page.getByRole('dialog').getByRole('button', {name, exact: true});
  const selectAccount = (key, name) => field(key).selectOption({label: name});
  const expectedAmount = async (label, amount) => {
    const row = page.getByText(label, {exact: true}).locator('..');
    assert.match(await row.innerText(), new RegExp(`COP ${amount.replaceAll('.', '\\.')}`));
  };

  async function save(name, twice = false) {
    const button = dialogButton(name);
    if (twice) await button.evaluate(element => { element.click(); element.click(); });
    else await button.click();
    try {
      await page.locator('dialog').waitFor({state: 'hidden', timeout: 5000});
    } catch (error) {
      throw new Error(`${name}: ${await page.locator('#error').innerText()}`, {cause: error});
    }
  }

  async function addAccount(name, opening) {
    await act('go', 'Accounts & Cash');
    await act('editAccount');
    await fill('name', name);
    await fill('opening', opening);
    await save('Save');
  }

  async function planExpense(concept, amount, account) {
    await act('go', 'Obligations');
    await act('tab', 'Planned');
    await act('schedule', 'plan');
    await fill('concept', concept);
    await fill('amount', amount);
    await fill('date', '2027-01-04');
    await selectAccount('from', account);
    await save('Save schedule');
  }

  async function recordFromPlan(concept) {
    await act('go', 'Obligations');
    await act('tab', 'Planned');
    const planned = page.locator('.row').filter({hasText: concept});
    await planned.getByRole('button', {name: 'Details'}).click();
    await act('occ');
    await act('pay');
    await save('Record transaction');
  }

  const read = () => page.evaluate(async () => {
    const {openStore} = await import('/store.js');
    const {summary, today} = await import('/model.js');
    const {spendingCapacity} = await import('/protection.js');
    const {data} = await openStore();
    const day = today(data.zone);
    const state = summary(data, day);
    const capacity = spendingCapacity(data, day, state);
    return {
      moves: data.moves.filter(move => !move.void).map(move => move.type),
      plans: data.schedules.filter(plan => plan.kind === 'plan').length,
      current: Number(state.current / 100n),
      safe: Number(capacity.safe / 100n),
      accounts: Object.fromEntries(data.accounts.map(account => [account.name, Number(state.accounts[account.id] / 100n)])),
    };
  });

  if (scenario === 'funding') {
    await addAccount('Wallet A', '20.000');
    await addAccount('Wallet B', '180.000');
    await planExpense('Upcoming bill', '80.000', 'Wallet A');
    await act('go', 'Home');
    await act('spendingCapacity');
    await expectedAmount('Safe to Spend', '120.000');
    await act('fundAccount');
    assert.equal(await field('date').inputValue(), '2027-01-04');
    assert.equal(await field('amount').inputValue(), '60000');
    assert.match(await page.getByRole('dialog').innerText(), /Wallet A.*COP 60\.000/s);
    await save('Save planned transfer');
    assert.deepEqual(await read(), {moves: [], plans: 2, current: 200000, safe: 120000, accounts: {'Wallet A': 20000, 'Wallet B': 180000}});
    await recordFromPlan('Own-account transfer');
    assert.deepEqual(await read(), {moves: ['Self'], plans: 2, current: 200000, safe: 120000, accounts: {'Wallet A': 80000, 'Wallet B': 120000}});
    await recordFromPlan('Upcoming bill');
    assert.deepEqual(await read(), {moves: ['Self', 'Out'], plans: 2, current: 120000, safe: 120000, accounts: {'Wallet A': 0, 'Wallet B': 120000}});
  } else {
    await addAccount('Bank', '250.000');
    await planExpense('Known bill', '100.000', 'Bank');
    await act('go', 'Home');
    await act('spendingCapacity');
    await expectedAmount('Safe to Spend', '150.000');
    const before = await read();
    async function preview() {
      await act('simulatePurchase');
      await fill('concept', 'New purchase');
      await fill('amount', '80.000');
      await fill('date', '2027-01-04');
      await dialogButton('Preview purchase').click();
      await expectedAmount('Safe to Spend after', '70.000');
    }
    await preview();
    await dialogButton('Close').click();
    assert.deepEqual(await read(), before);
    await preview();
    await save('Add to Planned', true);
    assert.deepEqual(await read(), {moves: [], plans: 2, current: 250000, safe: 70000, accounts: {Bank: 250000}});
    await recordFromPlan('New purchase');
    assert.deepEqual(await read(), {moves: ['Out'], plans: 2, current: 170000, safe: 70000, accounts: {Bank: 170000}});
  }
  assert.deepEqual(view.errors, []);
  assert.deepEqual(view.outside, []);
}

async function main() {
  assert.ok(root, 'Set WALLAPP_TEST_PACKAGE to the extracted Windows package.');
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'wallapp-spending-'));
  let server;
  try {
    server = await startPackage(root, port, '0.3.0');
    for (const scenario of ['funding', 'simulation']) {
      const view = await openBrowser(path.join(workspace, scenario), server.origin, date);
      try {
        await run(view, scenario);
        console.log(`PASS ${path.basename(browser)} offline browser spending ${scenario}`);
      } catch (error) {
        console.error(await view.page.locator('body').innerText());
        throw error;
      } finally {
        await view.context.close();
      }
    }
  } finally {
    await server?.stop();
    await fs.rm(workspace, {recursive: true, force: true});
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
