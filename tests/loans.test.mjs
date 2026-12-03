import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,summary,validate,uid,allocate,scheduleSlot,month,amount} from '../app/model.js';
import {rates,installment,loanBook,loanPayment,payoff,importedPayment,convertLegacy} from '../app/loans.js';
import {classify,deleteItem,recover,renameSub,upgradeLedger} from '../app/management.js';
import {backup,parseBackup,csv} from '../app/store.js';
const day='2026-02-01';
function fixture(){
 const s=blank();s.accounts.push({id:'cash',name:'Wallet',kind:'Cash',opening:'200000000',date:'2026-01-01'});
 const t={tag:s.tags.find(t=>t.major==='Obligations').id,from:'cash',to:'',start:0,date:day,amount:'8884879'};
 const p={id:'loan',type:'Out',kind:'debt',before:0,count:12,principal:'100000000',final:t.amount,terms:[t],contracts:[{mode:'fixed',start:0,date:day,effective:'2026-01-01',count:12,fee:'0',rate:rates('','1').units}]};s.schedules.push(p);return {s,p};
}
function movement(s,p,value,date=day){const m={id:uid(),type:'Out',from:'cash',to:'',amount:String(value),tag:p.terms[0].tag,date};s.moves.push(m);return m;}
function pay(s,p,action,value,regular='0',date=day,extra={}){const m=movement(s,p,value,date);const b=loanPayment(s,p,{move:m,date,action,value,regular,...extra});validate(s);return b;}
test('Fixed monthly annuity, EA/EM, last-cent correction and zero-rate schedule',()=>{
 const {s,p}=fixture(),b=loanBook(s,p);assert.equal(b.next.amount,'8884879');assert.equal(b.rows.at(-1).ending,0n);
 assert.equal(b.rows.reduce((v,r)=>v+r.principalPart,0n),100000000n);
 assert.equal(rates('12.6825030132','').units,rates('','1').units);assert.throws(()=>rates('28','1'));
 assert.equal(installment('100',3,'0'),33n);
});
test('Imported installments appear twice at 01/01/2000 without a second cash debit',()=>{
 const {s,p}=fixture();for(const row of loanBook(s,p).rows.slice(0,2))importedPayment(s,p,row);
 const b=loanBook(s,p);assert.equal(b.outstanding,84151393n);assert.equal(s.moves.filter(m=>m.unknownDate&&m.date==='2000-01-01').length,2);
 assert.equal(summary(s,day).current,200000000n);assert.equal(summary(s,day).debt,b.outstanding);validate(s);
 const row=b.next,m=movement(s,p,row.amount);importedPayment(s,p,row,{move:m.id,amount:m.amount});assert.equal(s.moves.length,3);validate(s);
});
test('Minimum after partial, linked payment, principal and finance cost',()=>{
 const {s,p}=fixture();const m=movement(s,p,400000n);loanPayment(s,p,{action:'regular',move:m,date:day,value:m.amount});
 let b=loanBook(s,p);assert.equal(b.next.remaining,8484879n);assert.equal(b.outstanding,100000000n);
 b=pay(s,p,'regular',String(b.next.remaining));assert.equal(b.outstanding,92115121n);assert.equal(b.next.n,1);
 assert.equal([...b.costs.values()].reduce((a,b)=>a+b,0n),1000000n);
});
test('Custom payment can preserve payment or end date, split one cash movement, and reverse',()=>{
 for(const strategy of ['term','payment']){
  const {s,p}=fixture(),initial=loanBook(s,p),b=pay(s,p,strategy,'38884879','8884879');
  assert.equal(b.outstanding,62115121n);assert.equal(s.moves.length,1);assert.equal(s.links.length,2);
  if(strategy==='term'){assert.ok(b.last.date<initial.last.date);assert.equal(b.next.amount,initial.next.amount);}
  else{assert.equal(b.last.date,initial.last.date);assert.ok(BigInt(b.next.amount)<BigInt(initial.next.amount));}
  s.links=[];s.moves[0].void=true;assert.equal(loanBook(s,p).outstanding,initial.outstanding);
 }
});
test('Mid-cycle payoff and lender quote retire future interest; unlink reopens the loan',()=>{
 const {s,p}=fixture(),date='2026-01-16',q=payoff(s,p,date);
 assert.ok(q.interest>0n&&q.interest<1000000n);assert.equal(q.total,q.principal+q.interest);
 const b=pay(s,p,'payoff','100500000','0',date,{quote:true});assert.equal(b.scheduled,0n);assert.equal(summary(s,day).debt,0n);assert.equal(summary(s,day).current,99500000n);
 s.links=[];assert.equal(loanBook(s,p).outstanding,100000000n);
});
test('Renegotiation keeps actual movement and past row; legacy conversion preserves unpaid cash terms',()=>{
 const {s,p}=fixture();pay(s,p,'regular','8884879');p.contracts.push({...p.contracts[0],start:1,count:10,rate:'0',date:month(day,1),effective:day});
 const b=loanBook(s,p);assert.equal(b.rows[0].interest,1000000n);assert.equal(b.rows[1].interest,0n);assert.equal(s.moves.length,1);validate(s);
 const legacy=fixture();delete legacy.p.contracts;legacy.p.before=legacy.p.terms[0].start=2;
 const previous=summary(legacy.s,day);convertLegacy(legacy.s,legacy.p);const result=summary(legacy.s,day);assert.equal(result.current,previous.current);assert.equal(result.real,previous.real);assert.equal(result.debt,previous.debt);validate(legacy.s);
});
test('Cascade handles shared payments, complete transfers, account replacement and conflict-safe recovery',()=>{
 const {s,p}=fixture(),second=structuredClone(p);second.id='other';s.schedules.push(second);
 const m=movement(s,p,'1000000');for(const loan of [p,second])allocate(s,m,scheduleSlot(s,loan.id,0),'500000');
 const initial=summary(s,day);deleteItem(s,'schedules',p.id,{name:'loan'});assert.equal(s.moves.length,1);assert.equal(s.links.length,1);validate(s);
 recover(s,s.bin[0].id);validate(s);assert.equal(summary(s,day).current,initial.current);assert.equal(s.links.length,2);
 deleteItem(s,'schedules',p.id,{wholeShared:true});assert.equal(s.moves.length,0);assert.equal(s.links.length,0);recover(s,s.bin[0].id);
 s.accounts.push({...s.accounts[0],id:'bank',name:'Bank'});s.moves.push({...m,id:uid(),type:'Self',to:'bank',amount:'20'});
 deleteItem(s,'accounts','cash',{reassign:'bank'});assert.equal(s.schedules.length,2);assert.equal(s.moves.length,0);assert.equal(s.schedules.find(x=>x.id===p.id).terms[0].from,'bank');validate(s);
 s.schedules[0].terms[0].notes='Changed since deletion';assert.throws(()=>recover(structuredClone(s),s.bin[0].id),/changed/);
});
test('Typed names can repeat; shared subcategory rename and replacement preserve IDs and amounts',()=>{
 const {s,p}=fixture(),sub=s.subcategories.find(c=>c.major==='Obligations');
 const a=classify(s,sub.major,sub.id,'','Moto loan'),b=classify(s,sub.major,sub.id,'','Moto loan');assert.notEqual(a,b);
 renameSub(s,sub.id,'Vehicle loans');assert.equal(s.tags.find(t=>t.id===b).sub,'Vehicle loans');
 const alt=classify(s,sub.major,'+','Other debt','Other loan'),id=s.tags.find(t=>t.id===alt).subId;
 deleteItem(s,'subcategories',sub.id,{reclass:id});validate(s);assert.equal(s.schedules[0].id,p.id);recover(s,s.bin[0].id);validate(s);
});
test('Versioned backup retains recovery groups and loan terms',async()=>{
 const {s,p}=fixture();pay(s,p,'regular','8884879');deleteItem(s,'schedules',p.id);
 const file=await backup(s);assert.equal(file.payload.schemaVersion,3);const {ledger}=await parseBackup(new Blob([JSON.stringify(file)]));recover(ledger,ledger.bin[0].id);validate(ledger);assert.equal(loanBook(ledger,ledger.schedules[0]).outstanding,92115121n);
});
test('Version 1 restore preserves legacy loan terms and cash, then exports as version 3',async()=>{
 const {s,p}=fixture();delete p.contracts;p.terms[0].start=p.before=2;
 s.schema=1;delete s.bin;delete s.subcategories;for(const t of s.tags)delete t.subId;
 for(const field of ['preferences','occupations','protection','reporting'])delete s[field];
 const oldFile=await backup(s);assert.equal(oldFile.payload.schemaVersion,1);
 const restored=(await parseBackup(new Blob([JSON.stringify(oldFile)]))).ledger;
 validate(restored);assert.equal(restored.schema,3);assert.equal(restored.schedules[0].contracts,undefined);
 assert.equal(restored.moves.length,0);assert.deepEqual(summary(restored,day).accounts,summary(s,day).accounts);
 assert.equal(summary(restored,day).debt,summary(s,day).debt);
 assert.equal((await backup(restored)).payload.schemaVersion,3);
});
