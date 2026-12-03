const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {browser, openBrowser, startPackage} = require('./browser-runtime.cjs');

const packageRoot = path.resolve(process.env.WALLAPP_TEST_PACKAGE || path.join(__dirname, '..'));
const port = Number(process.env.WALLAPP_TEST_PORT || 48726);
const version = process.env.WALLAPP_TEST_VERSION || '0.3.1';
const date = '2027-04-03T17:00:00Z';

async function run() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(),'wallapp-report-'));
  let server, view;
  try {
    server = process.env.WALLAPP_TEST_ORIGIN ? {origin:process.env.WALLAPP_TEST_ORIGIN,stop:async()=>{}} :
      await startPackage(packageRoot,port,version);
    view = await openBrowser(profile,server.origin,date);
    const {page} = view;
    const dialog = page.getByRole('dialog');
    const action = (name,id) => page.locator('[data-action="'+name+'"]'+(id?'[data-id="'+id+'"]':'')).first().click();
    const field = name => dialog.locator('[name="'+name+'"]');
    const text = (name,value) => field(name).fill(value);
    async function submit(name) {
      await dialog.getByRole('button',{name,exact:true}).click();
      try {
        await dialog.waitFor({state:'hidden',timeout:3500});
      } catch {
        throw Error('Could not '+name+': '+await page.locator('#error').innerText());
      }
    }
    async function addExpense(concept,value,posted) {
      await action('newMove');
      await field('subId').selectOption({label:'Everyday'});
      await text('concept',concept);
      await text('amount',value);
      await text('date',posted);
      await submit('Save');
    }
    async function reportMarch() {
      await action('go','Reports');
      await action('report-period');
      for (const [name,value] of Object.entries({
        start:'2027-03-01',end:'2027-03-31',priorStart:'2027-02-01',priorEnd:'2027-02-28'
      })) await text(name,value);
      await submit('Apply');
    }
    const data = async()=>page.evaluate(async()=>{
      const {openStore}=await import('/store.js');
      const {balance}=await import('/model.js');
      const {data}=await openStore();
      return {
        moves:data.moves.length,
        split:data.reporting.splits[0],
        refunds:data.reporting.refunds.length,
        reviews:data.reporting.reviews.length,
        current:String(balance(data,data.accounts[0].id,'2027-04-03'))
      };
    });

    await action('editAccount');
    await text('name','Bank');
    await text('opening','200.000');
    await text('date','2027-03-01');
    await submit('Save');
    await action('go','Occupations');
    await action('occWorkAddJob');
    await text('name','Delivery');
    await text('start','2027-03-01');
    await field('account').selectOption({label:'Bank'});
    await submit('Save occupation');
    await action('occWorkAdd');
    await text('concept','Delivery shift');
    await text('gross','160.000');
    await text('workDate','2027-03-31');
    await dialog.getByText('Hours, units and payout coverage',{exact:true}).click();
    await text('minutes','240');
    await field('timing').selectOption('custom');
    await text('customDue','2027-04-02');
    await submit('Save activity');
    await action('go','Home');
    await addExpense('Fuel and groceries','100.000','2027-03-08');
    await action('go','Movements');
    await action('movement');
    await dialog.getByText('Spending allocation and refunds',{exact:true}).click();
    await action('report-split');
    await text('part-value-0','60.000');
    await field('part-tag-0').selectOption({label:'General › Everyday › Fuel'});
    await field('part-job-0').selectOption({label:'Delivery'});
    await action('report-add-part');
    await page.setViewportSize({width:320,height:760});
    assert.equal(await page.locator('#form').evaluate(form=>form.scrollWidth<=form.clientWidth),true);
    await page.setViewportSize({width:1280,height:720});
    await text('part-value-1','40.000');
    await field('part-tag-1').selectOption({label:'General › Everyday › Groceries'});
    await submit('Save allocation');
    assert.equal((await data()).split.parts.length,2);
    assert.equal((await data()).moves,1);

    await action('movement');
    await dialog.getByText('Spending allocation and refunds',{exact:true}).click();
    await action('report-refund-new');
    await text('date','2027-04-02');
    await text('value','10.000');
    await submit('Record and link');
    const afterRefund = await data();
    assert.equal(afterRefund.current,'11000000');
    assert.equal(afterRefund.moves,2);
    assert.equal(afterRefund.refunds,1);

    await reportMarch();
    await page.getByText('Percentage change · Unavailable',{exact:true}).first().waitFor();
    await page.locator('#main summary').filter({hasText:'Everyday · Fuel'}).click();
    await page.getByRole('button',{name:'View movement',exact:true}).last().click();
    await dialog.getByRole('heading',{name:'Fuel and groceries'}).waitFor();
    await action('dismiss');
    await action('report-mode','earnings');
    await page.locator('#main summary').filter({hasText:'Delivery ·'}).click();
    assert.match(await page.getByText('Net earned',{exact:true}).locator('..').innerText(),/COP 100\.000/);
    assert.match(await page.getByText('Net per hour',{exact:true}).locator('..').innerText(),/COP 25\.000/);

    await action('report-mode','review');
    await action('report-save-review');
    await submit('Save review');
    assert.equal((await data()).reviews,1);
    await action('go','Home');
    await addExpense('Forgotten debit','5.000','2027-03-04');
    await reportMarch();
    await action('report-mode','review');
    await page.getByText('Corrections found',{exact:false}).waitFor();

    await action('go','Calendar');
    await page.getByText('Refund or reimbursement',{exact:true}).waitFor();
    await action('report-period');
    await text('start','2027-03-01');
    await text('end','2027-03-31');
    await submit('Apply');
    assert.equal(await page.getByText('Refund or reimbursement',{exact:true}).count(),0);
    await page.getByText('Fuel and groceries',{exact:true}).waitFor();
    await page.getByText('Forgotten debit',{exact:true}).waitFor();
    await page.locator('#main .row').filter({hasText:'Delivery shift'}).getByRole('button',{name:'View source',exact:true}).focus();
    await page.keyboard.press('Enter');
    await dialog.getByRole('heading',{name:'Delivery shift'}).waitFor();
    await action('dismiss');

    await page.setViewportSize({width:320,height:760});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.deepEqual(view.errors,[]);
    assert.deepEqual(view.outside,[]);
    await view.context.close();
    view = await openBrowser(profile,server.origin,date);
    assert.equal((await view.page.evaluate(async()=>{
      const {openStore}=await import('/store.js');
      const {data}=await openStore();
      return data.reporting.reviews.length;
    })),1);
    assert.deepEqual(view.errors,[]);
    assert.deepEqual(view.outside,[]);
    console.log('PASS '+path.basename(browser)+': spending comparison, split cost, net occupation earnings, refund, dated review corrections, calendar source, keyboard, narrow screen, and restart.');
  } catch (error) {
    console.error(error,view?.errors);
    if (view?.page && !view.page.isClosed()) console.error(await view.page.locator('body').innerText());
    process.exitCode=1;
  } finally {
    await view?.context.close();
    await server?.stop();
    await fs.rm(profile,{recursive:true,force:true});
  }
}
run();
