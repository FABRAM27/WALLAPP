const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {browser, startPackage, openBrowser} = require('./browser-runtime.cjs');

const root = path.resolve(process.env.WALLAPP_TEST_PACKAGE || path.join(__dirname, '..'));
const port = Number(process.env.WALLAPP_TEST_PORT || 48729);
const version = process.env.WALLAPP_TEST_VERSION || '0.3.1';
const instant = new Date('2027-01-03T12:00:00Z');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wallapp-calendar-'));
let server;
let view;

function action(action, id, scope = view.page) {
  const selector = '[data-action="' + action + '"]' + (id ? '[data-id="' + id + '"]' : '');
  return scope.locator(selector).first().click();
}

function dialog() {
  return view.page.getByRole('dialog');
}

const input = name => dialog().locator('[name="' + name + '"]');
const chooseAccount = (field, label = 'Wallet') => input(field).selectOption({label});
const text = selector => view.page.locator(selector).innerText();

async function submit(name) {
  await dialog().getByRole('button', {name, exact:true}).click();
  try {
    await dialog().waitFor({state:'hidden', timeout:4500});
  } catch {
    throw Error('Could not ' + name + '. ' + await text('#error') + '. Invalid fields: ' +
      await dialog().locator(':invalid').evaluateAll(fields => fields.map(field => field.name).join(', ')));
  }
}

async function audit() {
  return view.page.evaluate(async () => {
    const {openStore} = await import('/store.js');
    const {summary, today} = await import('/model.js');
    const {data} = await openStore();
    const view = summary(data, today(data.zone));
    return {
      day:view.day, upcoming:String(view.upcomingTotal), end:view.upcomingEnd, overdue:String(view.overdue),
      forecast:String(view.real), current:String(view.current), shortage:view.short?.date,
      billRoutes:view.rows.filter(row => row.kind === 'bill').map(row => ({
        key:row.key, date:row.date, amount:row.amount, paid:String(row.paid), remaining:String(row.remaining),
      }))
    };
  });
}

async function addPlan(concept, due, amount, direction = 'Out') {
  await action('schedule', 'plan');
  if (direction !== 'Out') await input('type').selectOption(direction);
  await input('concept').fill(concept);
  await input('date').fill(due);
  await input('amount').fill(amount);
  await chooseAccount(direction === 'Out' ? 'from' : 'to');
  await submit('Save schedule');
}

async function openOccurrence(date) {
  const row = view.page.locator('main .row').filter({hasText:date}).filter({has:view.page.locator('[data-action="occ"]')}).first();
  await action('occ', null, row);
}

async function main() {
  server = await startPackage(root, port, version);
  view = await openBrowser(profile, server.origin, instant);
  await action('editAccount');
  await input('name').fill('Wallet');
  await input('opening').fill('100.000');
  await submit('Save');
  await action('go', 'Obligations');
  await action('tab', 'Planned');
  await addPlan('Earlier overdue charge', '2027-01-02', '15.000');
  await addPlan('Today charge', '2027-01-03', '20.000');
  await addPlan('Charge at 30-day boundary', '2027-02-01', '30.000');
  await addPlan('Later charge', '2027-02-02', '40.000');
  await addPlan('Calendar anniversary charge', '2027-02-03', '50.000');
  await addPlan('Earlier shortage', '2027-01-07', '300.000');
  await addPlan('Recovery salary', '2027-01-22', '500.000', 'In');

  await action('go', 'Home');
  await action('tab', 'Upcoming Payments');
  await action('upcomingSettings');
  await input('value').fill('0');
  assert.match(await text('#timeframePreview'), /positive whole number.*Last saved total/s);
  await input('value').fill('1');
  await input('unit').selectOption('Months');
  assert.match(await text('#timeframePreview'), /3 February 2027/);
  await submit('Apply');
  let f = await audit();
  assert.equal(f.end, '2027-02-03');
  assert.equal(f.upcoming, '44000000');
  assert.equal(f.overdue, '1500000');
  assert.equal(f.forecast, '23500000');
  assert.equal(f.shortage, '2027-01-07');
  await action('queue', 'upcoming');
  assert.match(await view.page.locator('main').innerText(), /Outstanding · 5 items/);
  await action('go', 'Home');
  await action('forecast');
  await view.page.locator('main summary').filter({hasText:'7 January 2027'}).click();
  assert.match(await view.page.locator('main').innerText(), /Recovers 22 January 2027/);
  await action('forecastSettings');
  await input('value').fill('7');
  await input('charges').uncheck();
  await submit('Apply');
  f = await audit();
  assert.equal(f.forecast, '8500000');
  assert.equal(f.upcoming, '44000000');
  assert.equal(f.shortage, undefined);

  await action('go', 'Obligations');
  await action('tab', 'Recurring Payments');
  await action('schedule', 'bill');
  await input('concept').fill('Rent');
  await input('date').fill('2027-01-31');
  await input('amount').fill('90.000');
  assert.match(await text('#recurring-preview'), /31 January 2027.*28 February 2027.*31 March 2027/s);
  await submit('Save schedule');
  await action('series');
  await openOccurrence('28 February 2027');
  await action('editOcc', null, dialog());
  await input('amount').fill('100.000');
  await submit('Save changes');
  await openOccurrence('28 February 2027');
  await action('pay', null, dialog());
  await input('date').fill('2027-01-03');
  await input('amount').fill('30.000');
  await input('mode').selectOption('Partial payment');
  await submit('Record transaction');
  f = await audit();
  assert.equal(f.current, '7000000');
  const partial = f.billRoutes.find(row => row.date === '2027-02-28');
  assert.equal(partial.paid, '3000000');
  assert.equal(partial.remaining, '7000000');
  await openOccurrence('31 March 2027');
  await action('editOcc', null, dialog());
  await input('scope').selectOption('future');
  await input('amount').fill('120.000');
  await submit('Save changes');
  f = await audit();
  assert.ok(f.billRoutes.some(row => row.date === '2027-03-31' && row.amount === '12000000'));
  assert.ok(f.billRoutes.some(row => row.date === '2027-04-30'));
  await action('toggleSeries');
  await input('date').fill('2027-03-01');
  await submit('Pause series');
  assert.ok(!(await audit()).billRoutes.some(row => row.date === '2027-03-31' && row.remaining !== '0'));
  await action('toggleSeries');
  await input('date').fill('2027-03-31');
  await submit('Resume series');
  assert.ok((await audit()).billRoutes.some(row => row.date === '2027-03-31' && row.remaining === '12000000'));
  await action('endRecurring');
  await input('finish').selectOption('count');
  await input('limit').fill('3');
  await submit('End series');
  assert.ok(!(await audit()).billRoutes.some(row => row.date === '2027-04-30'));
  await action('go', 'Obligations');
  await action('tab', 'Recurring Payments');
  await action('recurringMonth');
  await input('chosen').fill('2027-02');
  await submit('Show commitments');
  assert.match(await view.page.locator('main').innerText(), /Settled.*COP 30\.000.*Unpaid.*COP 70\.000/s);

  await view.page.clock.setFixedTime(new Date('2027-01-04T05:00:00Z'));
  await view.page.reload();
  f = await audit();
  assert.equal(f.day, '2027-01-04');
  assert.equal(f.overdue, '3500000');
  assert.equal(f.forecast, '3500000');
  assert.deepEqual(view.errors, []);
  assert.deepEqual(view.outside, []);
  console.log('PASS ' + path.basename(browser) + ' ' + version +
    ': independent windows, a recovering shortfall, partial and future recurring edits, pause/resume, month totals, and rollover.');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  await view?.context.close();
  await server?.stop();
  fs.rmSync(profile, {recursive:true, force:true});
});
