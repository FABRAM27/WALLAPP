const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {browser, startPackage, openBrowser} = require('./browser-runtime.cjs');

const root = path.resolve(process.env.WALLAPP_TEST_PACKAGE || path.join(__dirname, '..'));
const port = Number(process.env.WALLAPP_TEST_PORT || 48739);
const version = process.env.WALLAPP_TEST_VERSION || '0.3.1';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wallapp-occupations-'));
const ledgerDay = new Date('2027-01-04T16:00:00Z');
let server, view, page;
const action = (act, id) => page.locator('[data-action="' + act + '"]' + (id ? '[data-id="' + id + '"]' : '')).first().click();
const input = name => page.locator('dialog [name="' + name + '"]');
const dialog = () => page.getByRole('dialog');
async function submit(name, {open = false} = {}) {
  await dialog().getByRole('button', {name, exact: true}).click();
  if (open) return;
  try {
    await dialog().waitFor({state: 'hidden'});
  } catch {
    throw Error('Failed ' + name + ': ' + await page.locator('#error').innerText());
  }
}
async function ledger() {
  return page.evaluate(async () => {
    const {openStore} = await import('/store.js');
    const {summary, today} = await import('/model.js');
    const {activityDetails} = await import('/occupations.js');
    const {data} = await openStore();
    const result = summary(data, today(data.zone));
    return {
      current: String(result.current), projected: String(result.real), moves: data.moves.length, links: data.links.length,
      activities: data.occupations.activities.map(activity => ({
        concept: activity.concept, due: activity.dueDate, remainder: String(activityDetails(data, activity).remaining)
      }))
    };
  });
}

(async () => {
  server = await startPackage(root, port, version);
  view = await openBrowser(profile, server.origin, ledgerDay);
  page = view.page;

  await action('editAccount');
  await input('name').fill('Bank');
  await input('opening').fill('0');
  await submit('Save');
  await action('go', 'Occupations');
  await action('occWorkAddJob');
  await input('name').fill('Delivery');
  await input('arrangement').selectOption('platform');
  await input('account').selectOption({label: 'Bank'});
  await input('mode').selectOption('weekly');
  await input('anchor').fill('2027-01-01');
  await submit('Save occupation');
  await page.getByRole('heading', {name: 'Delivery', exact: true}).waitFor();

  await action('occWorkAdd');
  await input('gross').fill('80.000');
  assert.equal(await input('timing').inputValue(), 'scheduled');
  await submit('Save activity');
  assert.deepEqual(await ledger(), {
    current: '0', projected: '8000000', moves: 0, links: 0,
    activities: [{concept: 'Payment', due: '2027-01-08', remainder: '8000000'}]
  });

  await action('go', 'Movements');
  await action('occWorkRegister', 'Pending');
  await page.locator('#main').getByText('Awaiting payment', {exact: true}).waitFor();
  await action('occWorkActivity');
  await action('occWorkPayout');
  await action('occWorkReceipt');
  await input('receiptAmount').fill('30.000');
  await submit('Record receipt', {open: true});
  await dialog().getByRole('heading', {name: 'Delivery payout'}).waitFor();
  assert.deepEqual(await ledger(), {
    current: '3000000', projected: '8000000', moves: 1, links: 1,
    activities: [{concept: 'Payment', due: '2027-01-08', remainder: '5000000'}]
  });

  await action('occWorkUnlink');
  await submit('Unlink receipt', {open: true});
  await dialog().getByRole('heading', {name: 'Delivery payout'}).waitFor();
  await action('occWorkMatch');
  await input('receiptAmount').fill('30.000');
  await submit('Confirm match', {open: true});
  await dialog().getByRole('heading', {name: 'Delivery payout'}).waitFor();
  assert.equal((await ledger()).moves, 1);
  assert.equal((await ledger()).activities[0].remainder, '5000000');

  await page.keyboard.press('Escape');
  await action('occWorkActivity');
  await action('occWorkEditActivity');
  await input('timing').selectOption('custom');
  await input('customDue').fill('2027-01-09');
  await submit('Save activity');
  assert.deepEqual(await ledger(), {
    current: '3000000', projected: '8000000', moves: 1, links: 1,
    activities: [{concept: 'Payment', due: '2027-01-09', remainder: '5000000'}]
  });
  await action('occWorkRegister', 'Posted');
  await page.locator('#main').getByText(/Partially received/).waitFor();

  await action('go', 'Occupations');
  await action('occWorkProfile');
  await input('profile').fill('Test profile');
  await submit('Save');
  await page.getByText('Profile · Test profile',{exact:true}).waitFor();
  await action('occWorkJob');
  await action('occWorkAddBonus');
  await input('name').fill('Delivery incentive');
  await input('tiers').fill('80000=10000');
  await submit('Save');
  assert.equal((await ledger()).projected,'8000000');
  await action('occWorkBonus');
  assert.match(await dialog().innerText(),/Qualified award\s+COP 10[.\s]000/);
  await submit('Confirm qualified award');
  assert.equal((await ledger()).projected,'9000000');
  assert.equal((await ledger()).current,'3000000');
  await page.locator('.row').filter({hasText:'Delivery incentive'}).locator('[data-action="occWorkActivity"]').click();
  await dialog().locator('[data-action="occWorkPayout"]').click();
  await action('occWorkReceipt');
  await input('receiptAmount').fill('10.000');
  await submit('Record receipt',{open:true});
  assert.equal((await ledger()).current,'4000000');
  assert.equal((await ledger()).projected,'9000000');
  await page.keyboard.press('Escape');
  await action('occWorkGoal');
  await input('name').fill('Daily delivery goal');
  await input('target').fill('100.000');
  await input('period').selectOption('day');
  await input('includeBonus').uncheck();
  await submit('Save');
  const goal=await page.locator('.row').filter({hasText:'Daily delivery goal'}).innerText();
  assert.match(goal,/20[.\s]000 remaining/);
  assert.match(goal,/COP 80[.\s]000 of COP 100[.\s]000/);

  assert.deepEqual(view.errors, []);
  assert.deepEqual(view.outside, []);
  await view.context.close();
  view = await openBrowser(profile, server.origin, ledgerDay);
  page = view.page;
  await page.setViewportSize({width: 375, height: 750});
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal((await ledger()).activities[0].remainder, '5000000');
  assert.deepEqual(view.errors, []);
  assert.deepEqual(view.outside, []);
  console.log('PASS ' + path.basename(browser) + ' ' + version + ': profile, payday, register, partial receipt, unlink, match, reschedule, bonus, income goal and offline restart.');
})().catch(async error => {
  console.error(error, view?.errors, await page?.locator('body').innerText());
  process.exitCode = 1;
}).finally(async () => {
  await view?.context.close();
  await server?.stop();
  fs.rmSync(profile, {recursive: true, force: true});
});
