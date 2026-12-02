const {chromium}=require(process.env.WALLAPP_PLAYWRIGHT || 'playwright'),{spawn}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const root=path.resolve(process.env.WALLAPP_TEST_PACKAGE||path.join(__dirname,'..')),port=Number(process.env.WALLAPP_TEST_PORT||48722),origin='http://127.0.0.1:'+port+'/';
const server=spawn(path.join(root,'Start Wallapp.exe'),['--test-server',String(port)],{windowsHide:true});let ctx,page;
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'wallapp-v2-')),errors=[],outside=[];
const audit=async()=>page.evaluate(async()=>{const {openStore}=await import('/store.js');const {summary,today}=await import('/model.js');const {data}=await openStore();const f=summary(data,today(data.zone));return {accounts:data.accounts.length,moves:data.moves.length,history:data.moves.filter(m=>m.unknownDate).length,debt:String(f.debt),current:String(f.current),schedules:data.schedules.length,bin:data.bin.length,links:data.links.length};});
async function launch(){
 ctx=await chromium.launchPersistentContext(profile,{headless:true,executablePath:process.env.WALLAPP_EDGE||'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',args:['--disable-background-networking','--no-first-run','--no-proxy-server']});
 await ctx.route('**/*',r=>{if(!r.request().url().startsWith(origin)){outside.push(r.request().url());return r.abort();}return r.continue();});
 page=ctx.pages()[0]||await ctx.newPage();page.setDefaultTimeout(30000);page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text())});page.on('requestfailed',r=>console.log('FAILED',r.url(),r.failure()));page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.goto(origin);await page.getByRole('heading',{name:'Financial overview'}).waitFor();
}
const act=(a,id)=>page.locator('[data-action="'+a+'"]'+(id?'[data-id="'+id+'"]':'')).first().click();
const fill=(k,v)=>page.locator('dialog [name="'+k+'"]').fill(v);
const select=(k,v)=>page.locator('dialog [name="'+k+'"]').selectOption(v);
async function save(t){await page.getByRole('dialog').getByRole('button',{name:t,exact:true}).click();try{await page.locator('dialog').waitFor({state:'hidden',timeout:4500});}catch(e){throw Error('Failed '+t+': '+await page.locator('#error').innerText()+' '+await page.locator('dialog :invalid').evaluateAll(xs=>xs.map(x=>x.name)));}}
(async()=>{
 for(let i=0;i<50;i++){try{if(server.exitCode!==null)throw Error('Test launcher exited');if((await (await fetch(origin+'wallapp-instance')).text())==='Wallapp-local-0.2.0')break;}catch{}await new Promise(r=>setTimeout(r,125));}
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
 await ctx.close();await launch();assert.equal((await audit()).schedules,2);await page.setViewportSize({width:320,height:760});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);console.log('PASS Edge loan creation, imported history, minimum/extra/payoff, rename, reconciliation, cascade, recovery, typed concept, subcategory creation, bill/account edits, cold restart and offline requests.');
})().catch(async e=>{console.error(e,errors,await page?.locator('body').innerText());process.exitCode=1;}).finally(async()=>{await ctx?.close();server.kill();});
