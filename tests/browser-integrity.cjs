const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {startPackage, openBrowser} = require('./browser-runtime.cjs');

const origin = process.env.WALLAPP_TEST_ORIGIN;
const instant = new Date('2027-03-05T17:00:00Z');
const button = (page, action, id) => page.locator('[data-action="'+action+'"]'+(id?'[data-id="'+id+'"]':'')).first();
const click = (page, action, id) => button(page,action,id).click();
const form = (page, name) => page.locator('dialog [name="'+name+'"]');
const submitButton = (page, name) => page.getByRole('dialog').getByRole('button',{name,exact:true});

async function submit(page,name){
  await submitButton(page,name).click();
  try {
    await page.locator('dialog').waitFor({state:'hidden',timeout:4500});
  } catch (error) {
    throw new Error(name+' did not finish. '+await page.locator('#error').innerText(),{cause:error});
  }
}

async function snapshot(page){
  return page.evaluate(async()=>{
    const {openStore}=await import('/store.js');
    const {summary,today}=await import('/model.js');
    const record=await openStore();
    const data=record.data, projection=summary(data,today(data.zone));
    return {data,current:String(projection.current),real:String(projection.real)};
  });
}

async function expense(page, description, amount, date){
  await click(page,'newMove');
  await form(page,'concept').fill(description);
  await form(page,'amount').fill(amount);
  await form(page,'date').fill(date);
  await submit(page,'Save');
}

async function receipt(page,id,value){
  await click(page,'occ',id+'/0');
  await click(page,'pay',id+'/0');
  await form(page,'amount').fill(value);
  await form(page,'mode').selectOption('Partial payment');
}

async function run(){
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'wallapp-integrity-'));
  let server,view;
  try {
    if(!origin)server=await startPackage(process.env.WALLAPP_TEST_PACKAGE,Number(process.env.WALLAPP_TEST_PORT||48732),'0.3.1');
    view=await openBrowser(profile,origin||server.origin,instant);
    const {context,page}=view;

    await click(page,'editAccount');
    await form(page,'name').fill('Bank');
    await form(page,'opening').fill('200.000');
    await form(page,'date').fill('2027-03-01');
    await submit(page,'Save');
    await expense(page,'Original March debit','30.000','2027-03-03');
    await click(page,'go','Accounts & Cash');
    await click(page,'account');
    await click(page,'verify');
    await form(page,'amount').fill('170.000');
    await submit(page,'Save comparison');
    await expense(page,'Backdated March debit','10.000','2027-03-04');
    await page.getByText('Balance changed since comparison',{exact:false}).click();
    const verification=await page.locator('details[open]').innerText();
    assert.match(verification,/Original calculated balance\s+COP 170[.\s]000/);
    assert.match(verification,/Recalculated balance\s+COP 160[.\s]000/);
    assert.match(verification,/Recalculated difference\s+COP 10[.\s]000/);
    assert.equal((await snapshot(page)).data.moves.length,2);

    await click(page,'go','Obligations');
    await click(page,'schedule','debt');
    await form(page,'concept').fill('Compare a modeled loan');
    await form(page,'principal').fill('1.000.000');
    await form(page,'em').fill('1');
    await form(page,'firstDate').fill('2027-03-15');
    await submit(page,'Review and save');
    await click(page,'loanOther');
    await form(page,'value').fill('100.000');
    const strategy=page.locator('#paymentPreview').getByRole('table');
    await strategy.waitFor();
    const cells=await strategy.locator('tbody tr').allTextContents();
    assert.equal(cells.length,2);
    assert.match(cells[0],/Reduce installment count.*COP/);
    assert.match(cells[1],/Reduce installment amount.*COP/);
    await click(page,'dismiss');
    assert.equal((await snapshot(page)).data.moves.length,2);
    assert.equal((await snapshot(page)).current,'16000000');

    await click(page,'go','Obligations');
    await click(page,'tab','Planned');
    await click(page,'schedule','plan');
    await form(page,'type').selectOption('In');
    await form(page,'concept').fill('Expected payment');
    await form(page,'amount').fill('80.000');
    await form(page,'to').selectOption({label:'Bank'});
    await submit(page,'Save schedule');
    const pending=(await snapshot(page)).data.schedules.find(r=>r.kind==='plan');

    const second=await context.newPage();
    second.on('pageerror',error=>view.errors.push(error.message));
    second.on('dialog',dialog=>dialog.accept());
    await second.clock.setFixedTime(instant);
    await second.goto(origin||server.origin);
    for(const tab of [page,second]){
      await click(tab,'go','Home');
      await click(tab,'tab','Upcoming Payments');
      await click(tab,'queue','expected');
      await receipt(tab,pending.id,'30.000');
    }
    await Promise.all([page,second].map(tab=>submitButton(tab,'Record transaction').click()));
    await Promise.all([page,second].map(tab=>tab.waitForFunction(()=>!document.querySelector('dialog').open||document.querySelector('#error').textContent.includes('changed'))));
    const concurrent=await snapshot(page);
    assert.equal(concurrent.data.moves.filter(m=>m.type==='In'&&!m.void).length,1);
    assert.equal(concurrent.data.links.filter(row=>row.key===pending.id+'/0').length,1);
    assert.equal(concurrent.current,'19000000');

    for(const tab of [page,second])if(await tab.locator('dialog').isVisible())await click(tab,'dismiss');
    await second.close();
    await page.reload();
    await click(page,'tab','Upcoming Payments');
    await click(page,'queue','expected');
    await receipt(page,pending.id,'50.000');
    await page.evaluate(()=>{
      const {put}=IDBObjectStore.prototype;
      IDBObjectStore.prototype.put=function(data,key){
        const request=put.call(this,data,key);
        IDBObjectStore.prototype.put=put;
        if(this.name==='ledger'&&key==='active')this.transaction.abort();
        return request;
      };
    });
    await submitButton(page,'Record transaction').click();
    await page.getByText('Save interrupted.',{exact:false}).waitFor();
    assert.equal((await snapshot(page)).current,'19000000');
    assert.equal(await form(page,'amount').inputValue(),'50.000');
    await page.evaluate(()=>{
      const {put}=IDBObjectStore.prototype;
      IDBObjectStore.prototype.put=function(){
        IDBObjectStore.prototype.put=put;
        throw new DOMException('Simulated storage limit','QuotaExceededError');
      };
    });
    await submitButton(page,'Record transaction').click();
    await page.getByText('This browser profile is out of storage.',{exact:false}).waitFor();
    assert.equal((await snapshot(page)).current,'19000000');
    assert.equal(await form(page,'amount').inputValue(),'50.000');
    await submit(page,'Record transaction');
    assert.equal((await snapshot(page)).current,'24000000');

    await button(page,'go','Home').press('Enter');
    await page.setViewportSize({width:360,height:760});
    await button(page,'newMove').press('Enter');
    await form(page,'amount').focus();
    await page.keyboard.type('2.000');
    await form(page,'concept').focus();
    await page.keyboard.type('Keyboard expense');
    await submitButton(page,'Save').press('Enter');
    await page.locator('dialog').waitFor({state:'hidden'});
    assert.equal((await snapshot(page)).current,'23800000');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.getByRole('button',{name:'Open menu'}).press('Enter');
    await button(page,'go','Movements').press('Enter');
    const [csv]=await Promise.all([page.waitForEvent('download'),button(page,'csv','filtered').press('Enter')]);
    const exported=await fs.readFile(await csv.path(),'utf8');
    assert.match(exported,/"Keyboard expense"/);
    assert.equal(exported.split('\r\n').length,6);
    assert.doesNotMatch(exported,/Compare a modeled loan/);
    assert.deepEqual(view.errors,[]);
    assert.deepEqual(view.outside,[]);
    console.log('PASS I09/I11/I13/I15: account comparison, loan preview, two-tab receipt, transaction abort, storage quota, keyboard posting and CSV.');
  } finally {
    await view?.context.close();
    await server?.stop();
    await fs.rm(profile,{recursive:true,force:true});
  }
}

run().catch(error=>{console.error(error);process.exitCode=1;});
