const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {browser,startPackage,openBrowser,verifyServedAssets}=require('./browser-runtime.cjs');
const root = path.resolve(process.env.WALLAPP_TEST_PACKAGE || path.join(__dirname, '..'));
const port = Number(process.env.WALLAPP_TEST_PORT || 48722);
const version = process.env.WALLAPP_TEST_VERSION || '0.3.0';
let server, view, page;
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'wallapp-smoke-'));
const audit=async()=>page.evaluate(async()=>{const {openStore}=await import('/store.js');const {summary,today}=await import('/model.js');const {data}=await openStore();const f=summary(data,today(data.zone));return {accounts:data.accounts.length,moves:data.moves.length,history:data.moves.filter(m=>m.unknownDate).length,debt:String(f.debt),current:String(f.current),schedules:data.schedules.length,bin:data.bin.length,links:data.links.length};});
async function launch(){
 view=await openBrowser(profile,server.origin);page=view.page;
}
const act=(a,id)=>page.locator('[data-action="'+a+'"]'+(id?'[data-id="'+id+'"]':'')).first().click();
const fill=(k,v)=>page.locator('dialog [name="'+k+'"]').fill(v);
const select=(k,v)=>page.locator('dialog [name="'+k+'"]').selectOption(v);
async function save(t){await page.getByRole('dialog').getByRole('button',{name:t,exact:true}).click();try{await page.locator('dialog').waitFor({state:'hidden',timeout:4500});}catch(e){throw Error('Failed '+t+': '+await page.locator('#error').innerText()+' '+await page.locator('dialog :invalid').evaluateAll(xs=>xs.map(x=>x.name)));}}
(async()=>{
 server=await startPackage(root,port,version);
 const assets=await verifyServedAssets(root,server.origin);
 await launch();await act('editAccount');await fill('name','Bank');await fill('opening','2.000.000');await save('Save');
 await act('go','Obligations');await act('schedule','debt');await fill('concept','Motorcycle loan');await fill('principal','1.000.000');await fill('em','1');await fill('firstDate','2026-01-31');await fill('effective','2026-01-01');await fill('prior','2');
 await save('Review and save');await page.getByRole('heading',{name:'Motorcycle loan'}).waitFor();
 assert.equal((await audit()).history,2);assert.equal((await audit()).current,'200000000');assert.equal((await audit()).debt,'84151393');
 await act('loanMinimum');await save('Confirm payment');assert.equal((await audit()).moves,3);assert.equal((await audit()).current,'191115121');
 await act('loanOther');await select('action','payment');await fill('value','100.000');await save('Confirm payment');assert.equal((await audit()).moves,4);
 await act('loanEdit');await fill('concept','Renamed motorcycle loan');await save('Review and save');assert.equal((await audit()).moves,4);
 await act('reconcileLoan');await fill('value','650.000');await save('Save comparison');
 await act('loanPayoff');await page.locator('[name="quote"]').check();await fill('value','700.000');await save('Confirm payment');assert.equal((await audit()).debt,'0');
 const after=await audit();await act('delete');await save('Confirm deletion');assert.equal((await audit()).schedules,0);assert.equal((await audit()).moves,0);
 await act('go','Data & Settings');await act('recoverGroup');await page.waitForFunction(()=>!document.querySelector('[data-action="recoverGroup"]'));assert.deepEqual(await audit(),after);
 await act('go','Obligations');await act('tab','Recurring Payments');await act('schedule','bill');await select('subId','+');await fill('newSub','Mobility');await fill('concept','Garage');await fill('amount','50.000');await save('Save schedule');
 await act('series');await act('editItem');await fill('concept','Garage parking');await fill('amount','60.000');await save('Review changes');await page.getByRole('heading',{name:'Garage parking'}).waitFor();
 await act('go','Accounts & Cash');await act('account');await act('editAccount');await fill('name','Main bank');await save('Save');
 assert.deepEqual(view.errors,[]);assert.deepEqual(view.outside,[]);await view.context.close();
 await launch();assert.equal((await audit()).schedules,2);await page.setViewportSize({width:320,height:760});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(view.errors,[]);assert.deepEqual(view.outside,[]);console.log(`PASS ${path.basename(browser)} ${version}: ${assets} served assets, loan creation, imported history, minimum/extra/payoff, rename, reconciliation, cascade, recovery, typed concept, subcategory creation, bill/account edits, cold restart and offline requests.`);
})().catch(async e=>{console.error(e,view?.errors,await page?.locator('body').innerText());process.exitCode=1;}).finally(async()=>{await view?.context.close();await server?.stop();fs.rmSync(profile,{recursive:true,force:true});});
