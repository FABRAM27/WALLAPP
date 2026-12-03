const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {browser, openBrowser, startPackage} = require('./browser-runtime.cjs');

const packageRoot = path.resolve(process.env.WALLAPP_TEST_PACKAGE || path.join(__dirname, '..'));
const port = Number(process.env.WALLAPP_TEST_PORT || 48725);
const version = process.env.WALLAPP_TEST_VERSION || '0.3.1';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wallapp-protection-'));
const date = '2027-01-03';
let server, view, page;

const action = (name, id) => page.locator(`[data-action="${name}"]${id ? `[data-id="${id}"]` : ''}`).first().click();
const fill = (name, value) => page.locator(`dialog [name="${name}"]`).fill(value);
const select = (name, value) => page.locator(`dialog [name="${name}"]`).selectOption(value);
const button = name => page.getByRole('dialog').getByRole('button', {name, exact: true});
async function submit(name) {
    await button(name).click();
    try {
        await page.getByRole('dialog').waitFor({state: 'hidden', timeout: 4500});
    } catch (error) {
        throw Error(`${name} failed: ${await page.locator('#error').innerText()}`, {cause: error});
    }
}

async function fixture() {
    const category = await page.evaluate(async date => {
        const {openStore, transaction} = await import('/store.js');
        const {data, rev} = await openStore();
        const classification = data.tags.find(tag => tag.name === 'Groceries');
        await transaction(rev, ({data: s}) => {
            s.accounts.push({id: 'cash', name: 'Cash', kind: 'Cash', date, opening: '2000000'});
            s.accounts.push({id: 'bank', name: 'Bank', kind: 'Account', date, opening: '18000000'});
            s.schedules.push({id: 'charge', kind: 'plan', type: 'Out', before: 0, count: 1,
                terms: [{start: 0, date: '2027-01-04', tag: classification.id, from: 'cash', to: '', amount: '8000000'}]});
        });
        return classification.subId;
    }, date);
    await page.reload();
    await page.getByRole('heading', {name: 'Financial overview'}).waitFor();
    return category;
}

function audit() {
    return page.evaluate(async date => {
        const {openStore} = await import('/store.js');
        const {slotByKey, summary} = await import('/model.js');
        const {spendingCapacity} = await import('/protection.js');
        const {data} = await openStore();
        const forecast = summary(data, date);
        const capacity = spendingCapacity(data, date, forecast);
        const transfer = data.schedules.find(row => row.type === 'Self');
        return {
            current: String(forecast.current), safe: String(capacity.safe),
            cash: String(forecast.accounts.cash), bank: String(forecast.accounts.bank),
            budgetCount: capacity.budgets.length, earmarkCount: capacity.earmarks.length,
            chargeDue: String(slotByKey(data, 'charge/0').remaining),
            transfer: transfer?.id, purchases: data.schedules.filter(row => row.id !== 'charge' && row.type === 'Out').length,
            moves: data.moves.length, recoverable: data.bin.length,
        };
    }, date);
}

(async () => {
    server = await startPackage(packageRoot, port, version);
    view = await openBrowser(profile, server.origin, new Date('2027-01-03T17:00:00Z'));
    page = view.page;
    const category = await fixture();
    assert.equal((await audit()).safe, '12000000');
    await action('spendingCapacity');
    await action('budgetEdit');
    await fill('name', 'Groceries budget');
    await select('subId', category);
    await fill('amount', '100.000');
    await page.locator('dialog [name=protect]').check();
    await submit('Save budget');
    assert.equal((await audit()).safe, '10000000');
    await page.getByText('Groceries budget ·', {exact: false}).click();
    await action('budgetRecords');
    await page.getByRole('heading', {name: 'Budget records'}).waitFor();
    await page.getByText('Unpaid commitment', {exact: false}).waitFor();
    await action('back');
    await action('earmarkEdit');
    await fill('name', 'Grocery envelope');
    await fill('amount', '80.000');
    await select('account', 'cash');
    await select('occurrence', 'charge/0');
    await submit('Save earmark');
    assert.equal((await audit()).safe, '10000000');
    await page.getByText('Grocery envelope ·', {exact: false}).click();
    await action('earmarkDelete');
    await submit('Delete and keep in recovery');
    assert.equal((await audit()).earmarkCount, 0);
    assert.equal((await audit()).recoverable, 1);
    await action('go', 'Data & Settings');
    await action('recoverGroup');
    await page.waitForFunction(() => !document.querySelector('[data-action="recoverGroup"]'));
    assert.equal((await audit()).earmarkCount, 1);

    await action('go', 'Home');
    await action('fundAccount', 'cash/2027-01-04');
    assert.equal(await page.locator('dialog [name=date]').inputValue(), '2027-01-04');
    assert.equal(await page.locator('dialog [name=amount]').inputValue(), '60000');
    assert.match(await page.locator('#protection-preview').innerText(), /Bank after transfer/);
    await submit('Save planned transfer');
    let result = await audit();
    assert.deepEqual([result.current, result.bank, result.cash, result.moves], ['20000000', '18000000', '2000000', 0]);
    await action('occ', result.transfer + '/0');
    await action('pay', result.transfer + '/0');
    await submit('Record transaction');
    result = await audit();
    assert.deepEqual([result.current, result.bank, result.cash, result.moves], ['20000000', '12000000', '8000000', 1]);

    await action('spendingCapacity');
    await action('simulatePurchase');
    await fill('concept', 'Planned repair');
    await fill('amount', '40.000');
    await select('account', 'bank');
    await button('Preview purchase').click();
    await page.getByRole('heading', {name: 'Purchase scenario'}).waitFor();
    assert.match(await page.getByRole('dialog').innerText(), /Safe to Spend after\s+COP 60\.000/);
    assert.equal((await audit()).purchases, 0);
    await submit('Add to Planned');
    result = await audit();
    assert.deepEqual([result.purchases, result.current, result.safe], [1, '20000000', '6000000']);
    await page.reload();
    await page.getByRole('heading', {name: 'Financial overview'}).waitFor();
    assert.deepEqual(await audit(), result);
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.outside, []);
    console.log(`PASS ${path.basename(browser)} ${version}: budget, earmark overlap and recovery, funding transfer and accepted purchase scenario.`);
})().catch(async error => {
    console.error(error, view?.errors, await page?.locator('body').innerText());
    process.exitCode = 1;
}).finally(async () => {
    await view?.context.close();
    await server?.stop();
    fs.rmSync(profile, {recursive: true, force: true});
});
