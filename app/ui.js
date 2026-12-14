import {rates,installment,validateContract,loanBook,loanPayment,payoff,importedPayment,convertLegacy} from './loans.js';
import {classify,renameSub,related,deleteItem,recover,recordRecovery} from './management.js';
import {validate} from './model.js';
import {majors,uid,check,today,dateOK,plus,month,amount,inputMoney,money,blank,label,tag,slotByKey,occurrences,override,balance,summary,status,allocate} from './model.js';
import {openStore,transaction,backup,parseBackup,csv,saveFile} from './store.js';
import {firstRecurringIndex,readWindow,recurringDate,windowEnd} from './calendar.js';
import {recurringSlots} from './model.js';
import {createProtectionUI} from './protection-ui.js';
import {createReportingUI} from './reporting-ui.js';
import {spendingReport} from './reporting.js';
import {protectionDependencies} from './protection.js';
import {earnedRows,refreshOccupationPayouts} from './occupations.js';
import {makeOccupationsUI} from './occupations-ui.js';

const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={home:'M3 10 12 3l9 7v11h-6v-7H9v7H3z',moves:'M3 7h16m-4-4 4 4-4 4M21 17H5m4-4-4 4 4 4',debt:'M5 3h14v18l-3-2-4 2-4-2-3 2zM8 8h8M8 12h5',wallet:'M3 6h15v3H4V6l13-3v3M3 8h18v12H3zM16 13h5v3h-5z',settings:'M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6',trend:'M3 17l6-6 4 3 8-9m-6 0h6v6',calendar:'M3 6h18v15H3zM7 3v6m10-6v6M3 11h18',plus:'M12 5v14M5 12h14',clock:'M12 2a10 10 0 1 0 .01 0M12 6v7l4 2',pie:'M12 3v9h9M9 4a9 9 0 1 0 11 11',in:'M18 5 6 17M6 8v9h9',out:'M6 18 18 6M9 6h9v9'};
const icon=k=>`<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]||paths.wallet}"/></svg>`;
const pages={Home:'home',Movements:'moves',Obligations:'debt','Accounts & Cash':'wallet',Occupations:'work',Calendar:'calendar',Reports:'pie','Data & Settings':'settings'};
const btn=(title,action,id='',style='secondary')=>`<button type="button" class="${style}" data-action="${esc(action)}" data-id="${esc(id)}">${title}</button>`;
const navbtn=(t,p)=>btn(esc(t),'go',p,'text');
const field=(t,k,v='',type='text',extra='')=>`<label>${t}<input name="${k}" type="${type}" value="${esc(v)}" ${extra}></label>`;
const opt=(v,t,sel)=>`<option value="${esc(v)}" ${String(v)===String(sel)?'selected':''}>${esc(t)}</option>`;
const select=(t,k,options,val)=>`<label>${t}<select name="${k}">${options.map(o=>opt(o[0],o[1],val)).join('')}</select></label>`;
const choices=a=>a.map(x=>[x,x]);
const checkbox=(t,k,v)=>`<label class="check"><input type="checkbox" name="${k}" ${v?'checked':''}>${t}</label>`;
const note=t=>`<div class="notice">${t}</div>`;
const empty=t=>`<p class="empty">${t}</p>`;
const title=(t,sub='',act='')=>`<div class="pagehead"><div><h1>${t}</h1>${sub?`<p>${sub}</p>`:''}</div>${act}</div>`;
const panel=(t,sub,body,act='')=>`<section class="panel"><div class="panelhead"><div><h2>${t}</h2>${sub?`<small>${sub}</small>`:''}</div>${act}</div>${body}</section>`;
const total=(t,n)=>`<div class="totalrow"><span>${t}</span><strong>${money(n)}</strong></div>`;
const pair=(a,b)=>`<div class="pair">${a}${b}</div>`;
const fullDate=d=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z'));
const shortDate=d=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z'));
let record,s,f,day,route={page:'Home',tab:'Summary'},trail=[],dialogSave,dialogChange,draftRev,dirty=false,operation,toastTimer,channel,editing=false,filtered=[],dialogOrigin;
const dialog=$('dialog'),form=$('form');
const viewContext={
 state:()=>({s,f,day,route}),btn,field,select,checkbox,note,empty,title,panel,total,pair,fullDate,
 esc,openForm,closeForm,save,done,navigate,render,recordRecovery,icon,
};
const protection=createProtectionUI(viewContext);
const reports=createReportingUI({...viewContext,earnedRows});
const occupations=makeOccupationsUI({...viewContext,get:()=>({s,day,route,record}),form});
const find=(table,id)=>s[table].find(x=>x.id===id);
const mtag=id=>tag(s,id);
const tagName=id=>mtag(id)?.name??'Unknown';
const mrow=m=>`<div class="row"><span class="tile ${m.type==='In'?'green':''}">${icon(m.type==='Self'?'moves':m.type.toLowerCase())}</span><div class="grow"><strong>${esc(tagName(m.tag))}</strong><small>${m.type} · ${fullDate(m.date)}${m.unknownDate?' · 01/01/2000 · Actual date unknown':''}${m.estimated?' · Estimated amount':''}${m.cashEffect==='opening'?' · Included in opening balance':''}${m.void?' · Voided':''}</small></div><strong>${m.type==='Out'?'−':m.type==='In'?'+':''}${money(m.amount)}</strong>${btn('Details','movement',m.id,'text')}</div>`;
function orow(o){
 const source=o.type==='In'?o.to:o.from;
 const p=pointOn(f.operationalPoints,o.date<day?day:o.date);
 const shortfall=o.type!=='In'&&p?.accounts[source]<0n;
 const warning=o.remaining>0n?(source==='?'?'Account not assigned':shortfall?'Account shortfall '+money(-p.accounts[source]):''):'';
 return `<div class="row"><div class="grow"><strong>${esc(tagName(o.tag))}</strong><small>${fullDate(o.date)} · ${o.type} · ${esc(label(s,source))}</small>${warning?btn(esc(warning),'account',source,'text'):''}${shortfall&&source!=='?'&&o.remaining>0n?btn('Plan funding transfer','fundAccount',source+'/'+o.date,'text'):''}</div><div class="right"><strong>${money(o.remaining||o.paid||o.amount)}</strong><small class="${o.remaining&&o.date<day?'over':o.remaining?'':'good'}">${esc(status(o,day))}</small></div>${btn('Details','occ',o.key,'text')}</div>`;
}
function pointOn(points,date){
 if(date<points[0]?.date||date>points.at(-1)?.date)return null;
 let lo=0,hi=points.length;
 while(lo<hi){const mid=Math.floor((lo+hi)/2);if(points[mid].date<=date)lo=mid+1;else hi=mid;}
 return points[lo-1];
}
function navigate(next,remember=true){if(remember)trail.push({route:structuredClone(route),scroll:scrollY});route=next;document.body.classList.remove('menu');render();window.scrollTo(0,0);}
function back(){const prev=trail.pop();if(prev){route=prev.route;render();window.scrollTo(0,prev.scroll);}else navigate({page:'Home'},false);}
function toast(t,action=''){clearTimeout(toastTimer);$('toast').innerHTML=esc(t)+action;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,8000);}
function setState(r){record=r;s=r.data;day=today(s.zone);f=summary(s,day);}
async function refresh(){setState(await transaction(null,null));render();}
let lastUndo=null;
async function save(edit,rev=draftRev,op=operation,reviewed=false){
 const before=record;
 check(before.rev===rev,'The ledger changed in another window. Review the current record before saving.');
 const next=structuredClone(before);edit(next.data,next);
 refreshOccupationPayouts(next.data);
 validate(next.data);
 if(!reviewed&&dialog.open&&editing&&/^(Edit |Pause |Resume )/.test($('dialogtitle').textContent)){
  const affected=new Set();
  for(const p of before.data.schedules){
   const after=next.data.schedules.find(x=>x.id===p.id);
   const overrides=data=>data.overrides.filter(o=>o.key.startsWith(p.id+'/'));
   if(JSON.stringify(after)!==JSON.stringify(p)||JSON.stringify(overrides(next.data))!==JSON.stringify(overrides(before.data)))
    related(before.data,'schedules',p.id).movements.forEach(m=>affected.add(m));
  }
  check(confirm('Apply these changes?'+keepList([...affected])+'\n\n'+cashPreview(next.data)),'Review canceled.');
 }
 const r=await transaction(rev,wrap=>{wrap.data=next.data;wrap.backup=next.backup;},op);
 lastUndo=before.data.id===r.data.id?{rev:r.rev,data:before.data}:null;
 setState(r);channel?.postMessage('changed');render();
}
function openForm(t,body,saveFn,buttons='Save',change=null){
 dialogOrigin=document.activeElement;draftRev=record.rev;operation=uid();editing=!!saveFn;dirty=false;dialogSave=saveFn;dialogChange=change;
 $('dialogtitle').textContent=t;$('fields').innerHTML=body;$('error').textContent='';
 $('actions').innerHTML=btn('Close','dismiss','','quiet')+(saveFn?`<button type="submit" class="primary">${esc(buttons)}</button>`:'');
 if(!dialog.open)dialog.showModal();inlineUI();
}
function closeForm(force=false){if(!force&&dirty&&!confirm('Discard the changes in this form?'))return;dialog.close();dirty=false;editing=false;if(dialogOrigin?.isConnected)dialogOrigin.focus();}
dialog.addEventListener('cancel',e=>{e.preventDefault();closeForm();});$('close').onclick=()=>closeForm();
form.oninput=e=>{if(editing)dirty=true;dialogChange?.(e);};
form.onchange=e=>{if(editing)dirty=true;dialogChange?.(e);};
form.onsubmit=async e=>{e.preventDefault();if(!dialogSave||form.dataset.busy)return;form.dataset.busy='1';try{await dialogSave(Object.fromEntries(new FormData(form)),e.submitter?.value); }catch(err){if(err.name!=='AbortError')$('error').textContent=err.message;}finally{delete form.dataset.busy;}};
const tabs=(options,active)=>`<div class="tabs" aria-label="Views">${options.map(t=>`<button data-action="tab" data-id="${esc(t)}" aria-pressed="${t===active}">${esc(t)}</button>`).join('')}</div>`;
const addMove=btn(`${icon('plus')} Add movement`,'newMove','','primary');
function cards(){
 const card=(name,n,sub,action,i,cls='')=>`<button class="card ${cls==='lead'?'lead':''}" data-action="${action}"><span class="flex"><span class="tile ${cls}">${icon(i)}</span>${name}</span><strong>${money(n)}</strong><small>${sub}</small></button>`;
 return `<div class="cards">${card('Current Balance',f.current,'Owned · '+fullDate(day),'accounts','wallet','lead')}<div class="forecast-card">${card('Real Balance',f.real,forecastDescription(),'forecast','trend','green')}${btn('Forecast settings','forecastSettings','','text')}</div>${protection.card()}${card('Obligations',f.debt,'Principal and unpaid contract balances · '+fullDate(day),'debts','debt','purple')}</div>`;
}
const forecastDescription=()=>`${f.forecastSettings.value} ${f.forecastSettings.unit} · Income ${f.forecastSettings.income?'on':'off'} · Charges ${f.forecastSettings.charges?'on':'off'} · through ${fullDate(f.end)}`;
function curve(){
 const epoch=d=>Date.parse(d+'T00:00:00Z'),start=epoch(day),span=Math.max(1,epoch(f.end)-start);
 const low=f.low.value,high=f.points.reduce((v,p)=>p.value>v?p.value:v,low);
 const xy=f.points.map(p=>`${(epoch(p.date)-start)*600/span},${high===low?72:120-Number((p.value-low)*100n/(high-low))}`);
 if(xy.length===1)xy.push('600,'+xy[0].split(',')[1]);
 return `<svg class="spark" viewBox="0 0 600 145" preserveAspectRatio="none" role="img" aria-label="Projected closing balances. Open forecast for the full data table."><defs><linearGradient id="wash" x2="0" y2="1"><stop stop-color="#6f95ff" stop-opacity=".35"/><stop offset="1" stop-color="#eaf1ff" stop-opacity=".15"/></linearGradient></defs>${[26,72,120].map(y=>`<path d="M0 ${y}H600" stroke="#d8e2ef" stroke-dasharray="4 5"/>`).join('')}<polygon points="0,145 ${xy.join(' ')} 600,145" fill="url(#wash)"/><polyline points="${xy.join(' ')}" fill="none" stroke="#335dda" stroke-width="3" vector-effect="non-scaling-stroke"/></svg><div class="axis"><span>${shortDate(day)}</span><span>${shortDate(f.end)}</span></div>`;
}
function range(){const first=day.slice(0,7)+'-01';return [route.start||first,route.end||plus(month(first,1),-1)];}
function activity(){
 const [a,b]=range(),list=s.moves.filter(m=>!m.void&&!m.unknownDate&&m.date>=a&&m.date<=b);
 const sum=t=>list.filter(x=>x.type===t).reduce((v,x)=>v+BigInt(x.amount),0n);
 const inc=sum('In'),out=sum('Out'),costs=financeCosts(a,b);
 const spending=spendingReport(s,a,b);
 return panel('Completed activity',`${fullDate(a)} – ${fullDate(b)}`,`<div class="stats">${[['Income',inc],['Spending',out],['Net movement',inc-out]].map(([t,n])=>`<div>${btn(t,'activity',t,'text')}<strong>${money(n)}</strong></div>`).join('')}</div>${costs.length?'<details><summary>Financing costs · '+money(costs.reduce((v,x)=>v+x.cost,0n))+'</summary>'+costs.map(({m,cost})=>total(btn(esc(tagName(m.tag)),'movement',m.id,'text'),cost)).join('')+'</details>':''}`+
 (spending.recovered?total('Recovered spending',spending.recovered)+total('Net spending after refunds',spending.net):''),btn('Change period','period','','text')+btn('Spending by subcategory and concept','reportHome','','text'));
}
function home(){
 const tab=route.tab||'Summary',first=s.accounts.length?'':`<div class="onboard"><div><strong>Set your starting balance</strong><small>Add your first account or cash wallet to begin.</small></div>${btn('Add first account','editAccount','','secondary')}</div>`;
 const payments=(name,rows,k,caption)=>panel(name,caption,`<div class="stats"><div><small>Outstanding · ${rows.length} items</small><strong>${money(rows.reduce((v,o)=>v+o.remaining,0n))}</strong></div></div>`+(rows.slice(0,3).map(orow).join('')||empty('No payments in this view.')),btn('View all','queue',k,'text'));
 const upcoming=payments('Upcoming payments',f.upcomingRows,'upcoming',fullDate(day)+' – '+fullDate(f.upcomingEnd));
 const overdue=payments('Overdue payments',f.due,'due',f.due.length?'Oldest unpaid · '+fullDate(f.due.map(o=>o.date).sort()[0]):'Before '+fullDate(day));
 return title('Financial overview','Your balances, payments and cash flow.',addMove)+tabs(['Summary','Upcoming Payments'],tab)+cards()+first+(tab==='Summary'?
 `<div class="grid"><div>${panel('Cash flow forecast',forecastDescription(),curve()+total('Lowest balance · '+shortDate(f.low.date),f.low.value)+(f.short?btn('First shortfall · '+shortDate(f.short.date)+' · '+money(-f.short.value),'point',f.short.date,'danger'):'<span class="pill good">No projected shortfall</span>'),btn('View forecast','forecast','','text'))}${activity()}</div><div>${upcoming}${overdue}${panel('Monthly commitments',fullDate(f.monthlyRecurring.start)+' – '+fullDate(f.monthlyRecurring.end),total('Calendar month total',f.monthlyRecurring.total)+btn('View calendar month','bills','','text'))}${protection.homeDetails()}</div></div>`:
 panel('Payment totals',fullDate(day)+' – '+fullDate(f.upcomingEnd),
  total(btn('Overdue and upcoming combined','queue','combined','text'),f.overdue+f.upcomingTotal)+
  `<div class="tools">${btn('Expected receipts','queue','expected','text')}${btn('Own-account transfers','queue','transfers','text')}</div>`,
  btn('Upcoming timeframe','upcomingSettings'))+upcoming+overdue);
}


function accountPage(id){
 if(!id)return title('Accounts & cash','Balances across your accounts and wallets.',btn('Add account','editAccount','','primary'))+panel('Owned funds','Balances as of '+fullDate(day),[...s.accounts,{id:'?',name:'Undefined',kind:'Unassigned money'}].map(a=>`<div class="row"><div class="grow"><strong>${esc(a.name)}</strong><small>${esc(a.kind)}${a.archived?' · Archived':''}</small></div><strong>${money(f.accounts[a.id])}</strong>${btn('Open','account',a.id,'text')}</div>`).join('')+total('Current Balance',f.current));
 const a=find('accounts',id);if(!a&&id!=='?')return accountPage('');
 return title(esc(label(s,id)),'Account details',btn('Add movement','newMove',id,'primary'))+panel('Available balance',fullDate(day),total('Current funds',f.accounts[id])+`<div class="actions">${a?btn('Edit account','editAccount',id)+btn('Delete account','delete','accounts/'+id,'danger')+btn('Verify balance','verify',id)+btn(a.archived?'Unarchive':'Archive','archiveAccount',id):''}</div>`)+(a?.verifications?.length?panel('Balance verifications','Original comparisons and recalculated balances',a.verifications.slice().reverse().map(v=>verificationDetails(id,v)).join('')):'')+panel('Movements','Confirmed activity',s.moves.filter(m=>!m.void&&(m.from===id||m.to===id)).sort(byDate).map(mrow).join('')||empty('No movements recorded.'))+panel('Account funding forecast','All scheduled commitments and eligible receipts · independent of Real Balance switches',pointTable(id))+panel('Scheduled activity','Open items using this account',f.rows.filter(o=>o.remaining&&(o.from===id||o.to===id)).slice(0,50).map(orow).join('')||empty('No pending commitments.'));
}
function verificationDetails(id,v){
 const recalculated=balance(s,id,v.date);
 return `<details><summary>${fullDate(v.date)} · ${String(recalculated)!==v.calculated?'Balance changed since comparison':'Comparison'}</summary>
  ${total('Observed balance',v.observed)}${total('Original calculated balance',v.calculated)}${total('Original difference',BigInt(v.observed)-BigInt(v.calculated))}
  ${total('Recalculated balance',recalculated)}${total('Recalculated difference',BigInt(v.observed)-recalculated)}
  ${btn('Open account history as of '+fullDate(v.date),'verificationHistory',id+'/'+v.date,'text')}</details>`;
}
const pageSize=50;
function pager(count){
 const current=route.listPage??0;
 if(count<=pageSize)return '';
 return `<div class="tools">${current>0?btn('Previous page','rowPage',current-1):''}<span>${current*pageSize+1}–${Math.min((current+1)*pageSize,count)} of ${count}</span>${(current+1)*pageSize<count?btn('Next page','rowPage',current+1):''}</div>`;
}
function pageRows(rows,renderer){
 const start=(route.listPage??0)*pageSize;
 return rows.slice(start,start+pageSize).map(renderer).join('')+pager(rows.length);
}
function pointTable(id){
 const points=id?f.operationalPoints:f.points;
 const count=Math.round((Date.parse(points.at(-1).date)-Date.parse(day))/86400000)+1;
 const start=(route.listPage??0)*pageSize,rows=[];
 for(let i=start;i<Math.min(start+pageSize,count);i++){
  const date=plus(day,i),p=pointOn(points,date);
  rows.push(`<tr><td>${btn(fullDate(date),'point',date,'text')}</td><td>${money(id?p.accounts[id]:p.value)}</td></tr>`);
 }
 return `<div class="scroll"><table><thead><tr><th>Ledger date</th><th>End-of-day balance</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`+pager(count);
}
function forecastPage(){
 const shortageDetails=f.shortages.map(item=>`<details><summary>${fullDate(item.start)} · lowest ${money(item.low.value)}</summary>${total('Lowest closing balance · '+fullDate(item.low.date),item.low.value)}<p>${item.recovery?'Recovers '+fullDate(item.recovery):'No recovery within this timeframe'}</p>${item.items.length?btn('Open contributing items','queue','shortage/'+item.start,'text'):''}</details>`).join('');
 return title('Balance forecast',fullDate(day)+' – '+fullDate(f.end),btn('Forecast settings','forecastSettings'))+
  panel('Balance breakdown',forecastDescription(),
   total(btn('Current funds','accounts','','text'),f.current)+
   total(btn('Overdue expenses','queue','due','text'),-f.overdue)+
   total(btn('Included expected income','queue','income','text'),f.expected)+
   total(btn('Included future charges','queue','window','text'),-f.expenses)+
   (f.excludedIncome?total(btn('Excluded expected income','queue','excludedIncome','text'),f.excludedIncome):'')+
   (f.excludedExpenses?total(btn('Excluded future charges','queue','excludedCharges','text'),f.excludedExpenses):'')+
   total('Real Balance',f.real)+
   (f.lateIncome.length?btn('Review late income · '+money(f.lateIncome.reduce((v,o)=>v+o.remaining,0n)),'queue','lateIncome','text'):'')+
   total('Lowest closing balance · '+fullDate(f.low.date),f.low.value))+
  panel('Shortfalls','Start, lowest balance and recovery',shortageDetails||empty('No projected shortfall.'))+
  panel('Daily balances','End-of-day funds under these settings',curve()+pointTable());
}
function queuePage(id){
 const recurringRange=o=>o.date>=day&&o.date<=f.end&&o.remaining>0n;
 const windows={
  due:['Overdue payments',f.due,day],
  debtDue:['Overdue installments',f.due.filter(o=>o.kind==='debt'),day],
  commitments:['30-day commitments',f.commitments.filter(o=>o.date>=day),f.commitmentEnd],
  upcoming:['Upcoming payments',f.upcomingRows,f.upcomingEnd],
  combined:['Overdue and upcoming payments',[...f.due,...f.upcomingRows],f.upcomingEnd],
  income:['Included expected income',f.forecastIncome,f.end],
  window:['Included future charges',f.forecastExpenses,f.end],
  excludedIncome:['Excluded expected income',f.rows.filter(o=>recurringRange(o)&&o.type==='In'),f.end],
  excludedCharges:['Excluded future charges',f.rows.filter(o=>recurringRange(o)&&o.type==='Out'),f.end],
  lateIncome:['Late income',f.lateIncome,day],
  expected:['Expected receipts',f.rows.filter(o=>o.remaining>0n&&o.type==='In'&&o.date<=f.upcomingEnd),f.upcomingEnd],
  transfers:['Own-account transfers',f.rows.filter(o=>o.remaining>0n&&o.type==='Self'&&o.date<=f.upcomingEnd),f.upcomingEnd],
 };
 const shortage=id.startsWith('shortage/')&&f.shortages.find(item=>item.start===id.slice(9));
 const [name,rows,end]=shortage?['Shortfall contributors',shortage.items,shortage.recovery??f.end]:(windows[id]??windows.upcoming);
 return title(name)+panel('Payments and receipts','Through '+fullDate(end),total('Outstanding · '+rows.length+' items',rows.reduce((v,o)=>v+o.remaining,0n))+(pageRows(rows,orow)||empty('No matching items.')));
}
function timeframeForm(forecast){
 const key=forecast?'forecast':'upcoming',current=s.preferences[key];
 const controls=pair(field(forecast?'Forecast timeframe':'Upcoming timeframe','value',current.value,'text','inputmode="numeric" autocomplete="off"'),select('Unit','unit',choices(['Days','Months','Years']),current.unit));
 const switches=forecast?checkbox('Include future income','income',current.income)+checkbox('Deduct future charges','charges',current.charges):'';
 openForm(forecast?'Forecast settings':'Upcoming timeframe',controls+switches+
  '<div id="timeframePreview" role="status" aria-live="polite"></div>',async d=>{
   const next=readPeriod(d);
   await save(data=>{data.preferences[key]=next;});
   done(forecast?'Forecast settings applied.':'Upcoming timeframe saved.');
  },'Apply',preview);
 document.querySelector('#actions [data-action="dismiss"]').textContent='Cancel';
 preview();
 function readPeriod(d){
  const config=readWindow(d.value,d.unit);
  if(forecast)Object.assign(config,{income:!!d.income,charges:!!d.charges});
  return config;
 }
 function preview(){
  const view=$('timeframePreview');
  try{
   const config=readPeriod(Object.fromEntries(new FormData(form)));
   const end=windowEnd(day,config);
   const draft=summary({...s,preferences:{...s.preferences,[key]:config}},day);
   view.innerHTML=note(fullDate(day)+' – '+fullDate(end))+total(forecast?'Projected Real Balance':'Upcoming total',forecast?draft.real:draft.upcomingTotal);
  }catch(e){view.innerHTML=note(esc(e.message))+total('Last saved total',forecast?f.real:f.upcomingTotal);}
 }
}
const byDate=(a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id);
function ledgerPage(){
 const z=route.filters||{},matches=m=>{
 const c=mtag(m.tag);
 return (!m.void||z.state==='Voided')&&(!z.state||(z.state==='Voided'?m.void:z.state==='Linked'?s.links.some(a=>a.move===m.id):!s.links.some(a=>a.move===m.id)))&&(!z.history||(z.history==='Unknown date'?m.unknownDate:z.history==='Opening balance history'?m.cashEffect==='opening':!m.unknownDate))&&(!z.type||z.type===m.type)&&(!z.from||m.date>=z.from)&&(!z.until||m.date<=z.until)&&(!z.account||m.from===z.account||m.to===z.account)&&(!z.major||c.major===z.major)&&(!z.sub||c.sub===z.sub)&&(!z.tag||z.tag===m.tag)&&(!z.excludeSelf||m.type!=='Self')&&(!z.q||[c.name,c.sub,m.notes,label(s,m.from),label(s,m.to)].join(' ').toLowerCase().includes(z.q.toLowerCase()));
 };
 filtered=s.moves.filter(matches).sort(byDate);
 return title('Movements','Posted cash and work activity in your ledger.',addMove)+occupations.movementPanel(z)+panel('Transaction history',`${filtered.length} matching movements`,`<div class="tools">${btn('Search & filters','filters')}${Object.values(z).some(Boolean)?btn('Clear filters','clear','','text'):''}${btn('Export filtered CSV','csv','filtered','text')}</div><div>${Object.entries(z).filter(([,v])=>v).map(([k,v])=>`<span class="pill">${esc(k)} · ${esc(k==='tag'?tagName(v):k==='account'?label(s,v):v)}</span> `).join('')}</div>`+(pageRows(filtered,mrow)||empty('No matching movements. Add a movement or change the filters.')));
}
const tabKind={'Obligations':'debt','Recurring Payments':'bill','Planned':'plan'};
function recurringPage(list){
 const chosen=route.recurringMonth||day.slice(0,7);
 const first=chosen+'-01', last=plus(month(first,1),-1);
 const charges=list.flatMap(p=>recurringSlots(s,p.id,first,last)).filter(o=>!o.inactive&&(!o.canceled||o.paid>0n)).sort((a,b)=>a.date.localeCompare(b.date)||a.key.localeCompare(b.key));
 const settled=charges.reduce((sum,o)=>sum+o.paid,0n), unpaid=charges.reduce((sum,o)=>sum+o.remaining,0n);
 const monthly=list.reduce((sum,p)=>sum+monthlyEquivalent(p,day),0n);
 return panel('Recurring Payments','Every cadence and subcategory',list.map(p=>{
  const terms=p.terms.at(-1), next=f.rows.find(o=>o.id===p.id&&o.date>=day&&o.remaining>0n);
  const labelText=[recurringState(terms),cadenceLabel(terms),terms.autopay?'Autopay · confirm when paid':'Manual',next&&'Next '+fullDate(next.date)].filter(Boolean).join(' · ');
  return `<div class="row"><div class="grow"><strong>${esc(tagName(terms.tag))}</strong><small>${esc(labelText)}</small></div><strong>${money(terms.amount)}</strong>${btn('Details','series',p.id,'text')}</div>`;
 }).join('')||empty('No recurring payments recorded.'))+
 panel('Monthly recurring commitments',fullDate(first)+' – '+fullDate(last),
  total('Settled',settled)+total('Unpaid',unpaid)+total('Calendar month total',settled+unpaid)+
  total('Current normalized monthly equivalent',monthly)+
  '<p class="muted">The normalized amount averages each active series. Daily series use a 365-day year. The total above follows the dates the charges are due.</p>'+
  recurringRows(charges,'monthly',(o)=>orow(o)+`<small>Settled ${money(o.paid)} · Unpaid ${money(o.remaining)}</small>`),btn('Choose month','recurringMonth'));
}
function recurringRows(rows,kind,renderer=orow){
 const size=40, pages=Math.ceil(rows.length/size), page=Math.min(route[kind+'Page']||0,Math.max(0,pages-1));
 return rows.slice(page*size,(page+1)*size).map(renderer).join('')+(pages>1?`<div class="tools">${page>0?btn('Previous page','recurringListPage',kind+'/'+(page-1)):''}<span>Page ${page+1} of ${pages} · ${rows.length} occurrences</span>${page+1<pages?btn('Next page','recurringListPage',kind+'/'+(page+1)):''}</div>`:'')||empty('No matching recurring occurrences.');
}
function schedulePage(){
 const tab=route.tab||'Obligations',kind=tabKind[tab],list=s.schedules.filter(x=>x.kind===kind);
 if(kind==='bill')return title('Obligations','Manage debt, recurring payments and plans.',btn('Add recurring payment','schedule','bill','primary'))+tabs(Object.keys(tabKind),tab)+recurringPage(list);
 return title('Obligations','Manage debt, recurring payments and one-time plans.',btn('Add '+({debt:'obligation',plan:'planned item'}[kind]),'schedule',kind,'primary'))+tabs(Object.keys(tabKind),tab)+(kind==='debt'?debtOverview(list):'')+panel(tab,kind==='debt'?'Outstanding balances and installment progress':'One-time expenses, income and transfers',list.map(p=>{
 const rows=f.rows.filter(o=>o.id===p.id),next=rows.find(o=>o.remaining>0n),t=p.terms.at(-1),owed=rows.reduce((v,o)=>v+o.remaining,0n);
 const mode=p.contracts?.[0].mode,principal=mode==='fixed'?loanBook(s,p,day).outstanding:owed;
 const detail=kind==='debt'?(mode==='fixed'?'Modeled principal':'Unpaid lender schedule'):'One-time '+p.type;
 return `<div class="row"><div class="grow"><strong>${esc(tagName(t.tag))}</strong><small>${detail}${next?' · Next '+fullDate(next.date)+' · '+money(next.remaining):''}</small></div><strong>${money(kind==='debt'?principal:next?.remaining??0)}</strong>${btn('Details','series',p.id,'text')}</div>`;
 }).join('')||empty('No '+tab.toLowerCase()+' recorded.'))+(kind==='plan'?occupations.plannedPayroll(f.rows):'');
}
function debtOverview(list){
 const due=f.due.filter(o=>o.kind==='debt'),next=f.rows.find(o=>o.kind==='debt'&&o.date>=day&&o.remaining>0n);
 const payoffTotal=list.reduce((v,p)=>v+(p.contracts?payoff(s,p,day).total:f.rows.filter(o=>o.id===p.id).reduce((n,o)=>n+o.remaining,0n)),0n);
 return panel('Debt breakdown','As of '+fullDate(day),
  total('Modeled outstanding principal',f.modeledDebt)+total('Unpaid manual contractual balance',f.contractualDebt)+
  total(btn('Overdue installments','queue','debtDue','text'),due.reduce((v,o)=>v+o.remaining,0n))+
  (next?total(btn('Next installment · '+fullDate(next.date),'occ',next.key,'text'),next.remaining):'')+
  total('Combined estimated payoff today',payoffTotal)+
  '<p>Calculated loans use modeled accrual and fees. Manual loans use the unpaid lender schedule. Open a loan to review its figure or record a lender quote.</p>');
}
function seriesPage(id){
 const p=find('schedules',id);if(!p)return empty('This schedule is no longer available.');
 if(p.kind==='debt')return loanPage(p);
 if(p.kind==='bill')return recurringSeriesPage(p);
 const t=p.terms.at(-1),rows=f.rows.filter(o=>o.id===id),tot=rows.reduce((v,o)=>v+o.remaining,0n);
 return title(esc(tagName(t.tag)),esc(mtag(t.tag).major+' › '+mtag(t.tag).sub),btn('Edit item','editItem',id)+btn('Delete item','delete','schedules/'+id,'danger'))+panel('Schedule details',esc(label(s,p.type==='In'?t.to:t.from)),(p.kind==='debt'?total('Original principal',p.principal)+total('Agreed repayment at setup',BigInt(p.originalAmount??p.terms[0].amount)*BigInt(p.count-1)+BigInt(p.originalFinal??p.final))+total('Remaining debt',tot)+`<p>${p.before+rows.filter(o=>!o.remaining).length} of ${p.count} installments paid · ${p.before} paid before setup</p><small>EA ${esc(p.ea||'—')} · EM ${esc(p.em||'—')}</small>`:'')+(p.kind==='bill'?total('Standard monthly amount',t.amount)+btn(t.pause?'Resume':'Pause','toggleSeries',p.id):''))+
 panel('Occurrences',p.kind==='bill'?'Recorded history and projected monthly occurrences':'All installments and planned dates',rows.map(orow).join('')||empty('No unpaid installments or scheduled occurrences.'));
}
function recurringSeriesPage(p){
 const t=p.terms.at(-1), rows=f.rows.filter(o=>o.id===p.id), upcoming=rows.filter(o=>o.date>=day&&o.remaining>0n).slice(0,3);
 const statusText=[cadenceLabel(t),recurringState(t)].filter(Boolean).join(' · ');
 const ended=t.endDate||t.endCount!=null||!t.pause&&t.stop!=null;
 const stateButtons=ended?'':btn(t.pause?'Resume':'Pause','toggleSeries',p.id)+btn('End series','endRecurring',p.id);
 return title(esc(tagName(t.tag)),esc(mtag(t.tag).major+' › '+mtag(t.tag).sub),btn('Edit item','editItem',p.id)+btn('Delete item','delete','schedules/'+p.id,'danger'))+
 panel('Schedule details',esc(statusText),total('Standard charge',t.amount)+`<p>${esc(label(s,t.from))} → ${esc(label(s,t.to))}</p>`+
  (t.autopay?note('Autopay is expected. Confirm the actual debit to update cash.'):'')+(stateButtons?`<div class="tools">${stateButtons}</div>`:''))+
 panel('Next charges','Open a charge to change, skip or pay it.',upcoming.map(orow).join('')||empty('No future charges currently scheduled.'))+
 panel('Occurrences','Paid, skipped and upcoming dates',recurringRows(rows,'series'));
}
function settings(){
 return title('Data & settings','Manage this local ledger and its backups.')+panel('Data & backup','Financial records stay in this browser profile.',`<p>Use a full backup to recover your ledger or move it to another device. Backups and CSV files contain readable financial data.</p><p class="notice">${record.backup?'Last verified export: '+esc(record.backup.date)+(record.backup.hashRev===record.rev?'':' · check for recent changes'):'No verified full backup yet.'}</p><div class="actions">${btn('Export full backup','export','','primary')}${btn('Restore backup','import')}${btn('Export all CSV','csv','all')}</div>`)+panel('Ledger settings','Local storage · IndexedDB',`<p>Currency <strong>COP</strong> · Time zone <strong>${esc(s.zone)}</strong></p><small>Keep using this regular browser profile. Clearing site data or using a temporary profile can remove your ledger.</small><div>${btn('Change time zone','zone','','text')}${btn('Storage status','storage','','text')}</div>`)+panel('Classifications and parties','Shared by entry forms, reports and filters',`${btn('Add classification','editTag')} ${btn('Add external party','editParty')}<details><summary>Classification catalog (${s.tags.length})</summary>${s.tags.map(c=>`<div class="row"><span><i class="catdot" style="--dot:${esc(c.color)}"></i>${esc(c.major+' › '+c.sub+' › '+c.name)}${c.archived?' · Archived':''}</span>${btn('Edit','editTag',c.id,'text')}</div>`).join('')}</details><details><summary>External parties (${s.parties.length})</summary>${s.parties.map(p=>`<div class="row">${esc(p.name)}${p.archived?' · Archived':''}${btn('Edit','editParty',p.id,'text')}</div>`).join('')}</details>`);
}
function render(){
 const page=route.page;$('crumb').textContent=page;$('topdate').innerHTML=icon('calendar')+' '+fullDate(day);
 $('nav').innerHTML=Object.entries(pages).map(([name,k])=>btn(icon(k)+esc(name),'go',name,name===page?'active':'')).join('');
 let html='';
 if(route.detail==='forecast')html=forecastPage();
 else if(route.detail==='protection')html=protection.view();
 else if(route.detail==='queue')html=queuePage(route.id);
 else if(route.detail==='series')html=seriesPage(route.id);
 else if(page==='Home')html=home();
 else if(page==='Movements')html=ledgerPage();
 else if(page==='Accounts & Cash')html=accountPage(route.id);
 else if(page==='Obligations')html=schedulePage();
 else if(page==='Occupations')html=occupations.page(route.id);
 else if(page==='Reports'||page==='Calendar')html=reports.render(route);
 else html=settings()+subPanel()+binPanel();
 $('main').innerHTML=(trail.length?btn('‹ Back','back','','back text'):'')+html;
}
const acOptions=(selected,undef=true)=>[...(undef?[['?','Undefined · unassigned']]:[]),...s.accounts.filter(a=>!a.archived||a.id===selected).map(a=>[a.id,a.name])];
const parties=(selected)=>[['','Unspecified'],...s.parties.filter(x=>!x.archived||x.id===selected).map(x=>[x.id,x.name]),['+','Add new external party…']];
function endpoints(type,from,to){
 const fromOpts=type==='In'?parties(from):acOptions(from,type!=='Self'),toOpts=type==='Out'?parties(to):acOptions(to,type!=='Self');
 return pair(select('Money From','from',fromOpts,from),select('Money To','to',toOpts,to))+'<div id="partyinline"></div>';
}
function tagField(major,id){
 const t=mtag(id),subs=s.subcategories.filter(c=>c.major===major);
 return `<input type="hidden" name="tag" value="${esc(id||'')}">`+select('Subcategory','subId',[...subs.map(c=>[c.id,c.name]),['+','Create subcategory…']],t?.subId)+'<div id="taginline"></div>'+field('Concept · name of this item','concept',t?.name||'','text','required maxlength="180"');
}
function inlineUI(){
 const el=form.elements;
 if($('taginline')&&el.subId){if(el.subId.value==='+'&&!el.newSub)$('taginline').innerHTML=field('New subcategory','newSub','','text','required');else if(el.subId.value!=='+')$('taginline').innerHTML='';}
 if($('partyinline')){const add=el.from?.value==='+'||el.to?.value==='+';if(add&&!el.newParty)$('partyinline').innerHTML=field('New external party','newParty','','text','required');if(!add)$('partyinline').innerHTML='';}
}
function resolveFields(data,d,major){
 const tag=classify(data,major,d.subId,d.newSub,d.concept,d.tag);
 if(d.from==='+'||d.to==='+'){const p={id:uid(),name:d.newParty.trim(),archived:false};data.parties.push(p);if(d.from==='+')d.from=p.id;else d.to=p.id;}
 return {tag,from:d.from,to:d.to,notes:d.notes||''};
}
const notes=v=>`<label>Notes <textarea name="notes">${esc(v)}</textarea></label>`;
const amt=(title,k,v='')=>field(title,k,v,'text','inputmode="decimal" required placeholder="0,00"');
const dateField=(t,k,v)=>field(t,k,v,'date','required');
function changeInline(e){if(['from','to','subId'].includes(e.target.name))inlineUI();}
function done(msg,extra=''){closeForm(true);toast(msg,extra+(lastUndo?.rev===record.rev?btn('Undo','undo','','text'):''));}
function updated(old,n,msg){if(old!==n)check(confirm(msg),'No changes were saved.');}


function accountForm(id){
 const a=find('accounts',id),opening=a?inputMoney(a.opening):'';
 openForm(a?'Edit account':'Add account or cash wallet',field('Name','name',a?.name,'text','required maxlength="100"')+select('Type','kind',choices(['Account','Cash']),a?.kind)+pair(amt('Opening balance · COP','opening',opening),dateField('Opening date','date',a?.date||day))+note('The opening balance is the money held immediately before the first transaction on that date.'),async d=>{
  const v={name:d.name.trim(),kind:d.kind,opening:amount(d.opening,true),date:d.date};check(v.date<=day,'Choose an opening date through today.');
  if(a){const next=structuredClone(s);Object.assign(next.accounts.find(x=>x.id===id),v);await commitPreview(next,'Save account changes?',related(s,'accounts',id).movements);done('Account updated.');return;}
  const n=BigInt(v.opening)+(a?f.accounts[id]-BigInt(a.opening):0n);
  check(confirm('Save this account with a current balance of '+money(n)+'?'),'Review the opening amount.');
  await save(data=>{if(a)Object.assign(data.accounts.find(x=>x.id===id),v);else data.accounts.push({id:uid(),archived:false,...v});});done('Account saved.');
 });
}
function asPlan(data,m){
 const {type,date,amount:amt,tag,from,to,notes}=m;
 const p={id:uid(),kind:'plan',type,count:1,before:0,terms:[{start:0,date,amount:amt,tag,from,to,notes}]};data.schedules.push(p);return p;
}
function movementForm(id,account='',o=null){
 const old=find('moves',id),base=old||o||{},type=base.type||'Out',defFrom=base.from??(type==='In'?'':account||s.accounts.find(x=>!x.archived)?.id||'?'),defTo=base.to??(type==='Out'?'':account||'?');
 const major=o?mtag(o.tag).major:old?mtag(old.tag).major:'General';
 if(!old&&!o&&account==='?' )account='?';
 const options=choices(o?[type]:['Out','In','Self']);
 openForm(o?'Record '+({Out:'payment',In:'receipt',Self:'transfer'}[type]):old?'Edit movement':'Add movement',
 (o?note(`${esc(tagName(o.tag))} · due ${fullDate(o.date)} · unpaid ${money(o.remaining)}. Recording this confirms the transaction.`):'')+
 pair(select('Direction','type',options,type),amt('Amount · COP','amount',old?inputMoney(old.amount):o?inputMoney(o.remaining):''))+
 dateField('Actual date','date',old?.date||day)+'<div id="endpoints">'+endpoints(type,defFrom,defTo)+'</div><div id="classify">'+tagField(major,base.tag)+'</div>'+notes(base.notes)+
 (o?select('Apply to this occurrence','mode',choices(o.kind==='debt'?['Apply to installment','Partial payment']:['Settled in full at actual amount','Partial payment'])):'')+
 '<div id="entryhint"></div>',async(d,another)=>{
   const n=amount(d.amount);if(old&&s.links.some(l=>l.move===id&&l.kind))check(n===old.amount&&d.date===old.date&&d.type===old.type,'Reverse or unlink the special loan payment, then record its corrected allocation.');if(o)check(d.date<=day,'Use today or an earlier actual date.');
   const future=d.date>day,existingLinks=old?s.links.filter(x=>x.move===id):[];
   if(existingLinks.some(link=>find('schedules',link.key.split('/')[0])?.occupation)){
    check(!future&&d.type===old.type&&n===old.amount&&d.to===old.to,
     'Unlink the occupation payout before changing this receipt’s amount, direction or account, or making it a plan.');
   }
   if(future&&existingLinks.length){
    check(existingLinks.length===1,'This movement covers several occurrences. Review and unlink the allocations before converting it.');
    const prior=existingLinks[0],row=slotByKey(s,prior.key);
    check(d.type===row.type,'Keep the scheduled direction when moving this payment back to its occurrence.');
    check(n===old.amount,'Convert the original amount first. Then edit the reopened occurrence terms.');
    check(confirm('Remove the actual '+money(old.amount)+' from '+fullDate(old.date)+'? Its allocation of '+money(prior.amount)+' will reopen on the existing schedule. Move that occurrence to '+fullDate(d.date)+'?'),'Conversion canceled.');
    await save(data=>{data.links=data.links.filter(l=>l.id!==prior.id);data.moves.find(m=>m.id===id).void=true;override(data,row.key,{date:d.date,canceled:false});});
    done('Actual movement reversed and its existing occurrence rescheduled.');return;
   }
   if(existingLinks.length>1&&(old.amount!==n||old.type!==d.type))throw Error('This movement has split allocations. Review and unlink the affected allocations before changing its amount or direction.');
   if(old||o||future){
    const effect=n=>money(n);let msg=future?'Save a pending plan due '+fullDate(d.date)+'?':o?'Record '+d.type+' '+effect(n)+' on '+fullDate(d.date)+'?':'Apply this correction?';
    if(old)msg+='\nPrevious: '+old.type+' '+money(old.amount)+' · '+label(s,old.from)+' → '+label(s,old.to)+'.';
    msg+='\n'+(future?'Expected':'Actual')+': '+d.type+' '+money(n)+' · '+(d.from==='+'?d.newParty:label(s,d.from))+' → '+(d.to==='+'?d.newParty:label(s,d.to))+'.';
    if(o||existingLinks.length){const row=o||slotByKey(s,existingLinks[0].key),left=o?o.remaining:BigInt(row.amount)-(row.paid-BigInt(existingLinks[0].amount));const rest=(d.mode?.startsWith('Settled')||existingLinks[0]?.full)?0n:left>BigInt(n)?left-BigInt(n):0n;msg+='\nResulting unpaid amount: '+money(rest)+'.';}
    check(confirm(msg),'Review the transaction before saving.');
   }
   const mId=old?.id||uid();let newStatus='';
   const openingChanges=[];
   if(!future){for(const ac of s.accounts.filter(ac=>(ac.id===d.from||ac.id===d.to)&&ac.date>d.date)){
    const answer=prompt('This transaction predates '+ac.name+'’s opening on '+fullDate(ac.date)+'. To move its opening date to '+fullDate(d.date)+', enter the amount held immediately before that day’s first movement (COP). Cancel keeps the existing ledger.',inputMoney(ac.opening));
    check(answer!==null,'Opening change canceled.');const opening=amount(answer,true);
    const priorEffect=old&&!old.void?((old.to===ac.id?BigInt(old.amount):0n)-(old.from===ac.id?BigInt(old.amount):0n)):0n;
    const newEffect=(d.to===ac.id?BigInt(n):0n)-(d.from===ac.id?BigInt(n):0n);
    const preview=f.accounts[ac.id]-BigInt(ac.opening)+BigInt(opening)-priorEffect+newEffect;
    check(confirm(ac.name+' after both changes: '+money(preview)+'. Save the revised opening and transaction together?'),'Opening change canceled.');
    openingChanges.push({id:ac.id,opening,date:d.date});
   }}
   await save(data=>{
    for(const change of openingChanges)Object.assign(data.accounts.find(ac=>ac.id===change.id),change);
    const info=resolveFields(data,d,future?'Planned':major),m={id:mId,type:d.type,amount:n,date:d.date,...info,origin:old?.origin||(o?'payment':'independent'),void:false};
    if(future){if(old)data.moves.find(x=>x.id===id).void=true;asPlan(data,m);return;}
    if(old)Object.assign(data.moves.find(x=>x.id===id),m);else data.moves.push(m);
    if(existingLinks.length===1&&old.amount!==n){
      const l=data.links.find(x=>x.id===existingLinks[0].id),row=slotByKey(data,l.key),capacity=BigInt(row.amount)-(row.paid-BigInt(l.amount));
      if(l.full)l.settledAmount=String(BigInt(l.settledAmount??row.paid)-BigInt(l.amount)+BigInt(n));
      l.amount=String(l.historicalFull||l.full?BigInt(n):BigInt(n)>capacity?capacity:BigInt(n));
    }
    if(o){const row=slotByKey(data,o.key),full=d.mode.startsWith('Settled');
      let applied=BigInt(n);if(!full&&applied>row.remaining){check(confirm('Leave '+money(applied-row.remaining)+' unapplied on this movement?'),'Review the allocation amount.');applied=row.remaining;}
      allocate(data,m,row,applied,full);newStatus=status(slotByKey(data,o.key),day);
    }
   });
   const exitMsg=future?'Planned item saved.':o?money(n)+' · '+label(s,d.type==='In'?d.to:d.from)+' · '+newStatus:'Movement saved.';
   done(exitMsg,future?'':btn('View movement','movement',mId,'text'));if(another==='again')movementForm('',account);
 },o?'Record transaction':'Save',e=>{
   const el=form.elements;
   if(e.type==='input'&&e.target.name==='type')$('endpoints').innerHTML=endpoints(el.type.value,el.type.value==='In'?'':account||undefined,el.type.value==='Out'?'':account||undefined);
   if(e.target.name==='date'&&!o){const m=el.date.value>day?'Planned':major;if($('classify').dataset.major!==m){$('classify').innerHTML=tagField(m,base.tag);$('classify').dataset.major=m;}}
   changeInline(e);
   $('entryhint').innerHTML=el.date.value>day?note('This future entry will be saved as a planned item. Current funds will change when you confirm it.'):el.from?.value==='?'||el.to?.value==='?'?note('Undefined holds the unassigned owned side and contributes to Current Balance once.'):'';
 });
 $('classify').dataset.major=major;
 if(!o&&!old){$('actions').insertAdjacentHTML('afterbegin','<button type="submit" value="again" class="secondary">Save & add another</button>');$('fields').insertAdjacentHTML('beforeend',btn('Apply to a scheduled item','pickOccurrence','','text'));}
 if(defFrom==='?'||defTo==='?')$('entryhint').innerHTML=note('Undefined holds unassigned money and contributes to Current Balance.');
}
const defaultCadence={value:1,unit:'Months'};
const cadence=t=>t.interval??defaultCadence;
const dayConvention=t=>t.convention??'inclusive';
const isPeriodEnd=t=>cadence(t).unit==='Days'&&dayConvention(t)==='period-end';
const serviceStart=(t,date)=>isPeriodEnd(t)?plus(date,1-cadence(t).value):date;
function cadenceLabel(t){
 const {value,unit}=cadence(t);
 const name=value===1?unit.slice(0,-1):unit;
 if(unit!=='Days')return `Every ${value} ${name.toLowerCase()}`;
 if(isPeriodEnd(t))return `End of each ${value}-${name.toLowerCase().replace(/s$/,'')} billing period`;
 const step=dayConvention(t)==='inclusive'?Math.max(1,value-1):value;
 return `Every ${value} ${name.toLowerCase()} (${step} elapsed ${step===1?'day':'days'} between payments)`;
}
function recurringState(t){
 if(t.endDate)return `Ends on ${fullDate(t.endDate)}`;
 if(t.endCount!=null)return `Ends after ${t.endCount} occurrences`;
 if(t.pause)return `${t.pause>day?'Pause starts':'Paused from'} ${fullDate(t.pause)}`;
 if(t.stop!=null)return `Ends after ${t.stop} occurrences`;
 return '';
}
function monthlyEquivalent(p,asOf){
 const t=p.terms.filter(x=>(x.effective??x.date)<=asOf).at(-1);
 if(!t||t.pause&&t.pause<=asOf||t.endDate&&t.endDate<asOf)return 0n;
 const stop=Math.min(t.stop??Infinity,t.endCount??Infinity);
 if(Number.isFinite(stop)&&(stop<=t.start||recurringDate(t,stop-1)<asOf))return 0n;
 const {value,unit}=cadence(t),n=BigInt(t.amount);
 if(unit==='Days'){
  const interval=dayConvention(t)==='inclusive'?Math.max(1,value-1):value;
  const denominator=12n*BigInt(interval);
  return (n*365n+denominator/2n)/denominator;
 }
 const denominator=BigInt(value)*(unit==='Years'?12n:1n);
 return (n+denominator/2n)/denominator;
}
function cadenceFields(t){
 const {value,unit}=cadence(t);
 return pair(field('Repeat every','interval',value,'number','required min="1" step="1" inputmode="numeric"'),
  select('Interval unit','unit',choices(['Days','Months','Years']),unit))+
  `<div id="recurring-convention"${unit==='Days'?'':' hidden'}>${select('Day counting','convention',[
   ['inclusive','Count the previous due date as day 1'],['elapsed','Wait the full number of days'],['period-end','Due on the last day of each billing period']
  ],dayConvention(t))}</div>`;
}
function cadenceDateField(date,t,description='First payment due'){
 return `<label><span id="recurring-date-label" data-due-label="${esc(description)}">${isPeriodEnd(t)?'First day of billing period':esc(description)}</span><input name="date" type="date" required value="${esc(date)}"></label>`;
}
const recurrencePreview='<div id="recurring-preview" class="notice" aria-live="polite"></div><p id="recurring-validation" class="over" role="alert" hidden></p>';
function cadenceDraft(d,previous,start=0,originalInput=undefined){
 const interval=readWindow(d.interval,d.unit),convention=interval.unit==='Days'?d.convention:'elapsed';
 check(dateOK(d.date),'Choose a valid payment or billing date.');
 const old=previous&&cadence(previous), unchanged=old&&old.unit===interval.unit&&old.value===interval.value&&
  (interval.unit!=='Days'||dayConvention(previous)===convention)&&d.date===originalInput;
 const anchorDate=unchanged?(previous.anchorDate??serviceStart(previous,previous.date)):d.date;
 const anchorIndex=unchanged?(previous.anchorIndex??previous.start):start;
 const next={start,interval,convention,anchorDate,anchorIndex};
 next.date=recurringDate({...next,date:d.date},start);
 check(dateOK(next.date),'Choose a billing date that keeps the first charge in the supported date range.');
 return next;
}
function previewCadence(previous,start=0,originalInput,revised){
 const d=Object.fromEntries(new FormData(form)), preview=$('recurring-preview'), error=$('recurring-validation');
 if(!preview)return;
 $('recurring-convention').hidden=d.unit!=='Days';
 const period=d.unit==='Days'&&d.convention==='period-end';
 const dateLabel=$('recurring-date-label');
 if(dateLabel)dateLabel.textContent=period?'First day of billing period':dateLabel.dataset.dueLabel;
 try{
  const t=cadenceDraft(d,previous,start,originalInput), dates=[];
  const stop=Math.min(previous?.stop??Infinity,previous?.endCount??Infinity);
  for(let n=start;n<start+3&&n<stop;n++){
   let date;
   try{date=recurringDate(t,n);}catch{break;}
   if(!dateOK(date)||previous?.endDate&&date>previous.endDate)break;
   dates.push(period?`${fullDate(date)} · Service ${fullDate(serviceStart(t,date))} – ${fullDate(date)}`:fullDate(date));
  }
  preview.innerHTML=`<strong>${esc(cadenceLabel(t))}</strong><p>${revised?'Preview of revised scheduled dates':'Next scheduled charges'}</p>${dates.length?'<ul>'+dates.map(date=>`<li>${esc(date)}</li>`).join('')+'</ul>':'<p>No charges before the current end.</p>'}`;
  error.hidden=true;
 }catch(e){
  error.textContent=e.message+(preview.innerHTML?' The dates shown are from the last valid settings.':'');error.hidden=false;
 }
}
function recurringForm(){
 const major='Recurring Payments',from=s.accounts.find(a=>!a.archived)?.id||'?';
 openForm('Add recurring payment',tagField(major)+amt('Expected amount · COP','amount')+cadenceDateField(day,{})+cadenceFields({})+recurrencePreview+
  endpoints('Out',from,'')+checkbox('Autopay arrangement','autopay',false)+notes(''),async d=>{
   const terms={...cadenceDraft(d),effective:day,amount:amount(d.amount),autopay:!!d.autopay};
   await save(data=>{data.schedules.push({id:uid(),kind:'bill',type:'Out',count:1,before:0,terms:[{...terms,...resolveFields(data,d,major)}]});});
   done('Recurring schedule saved.');
  },'Save schedule',e=>{changeInline(e);if(['date','interval','unit','convention'].includes(e.target.name))previewCadence();});
 previewCadence();
}
function scheduleForm(kind){
 if(kind==='debt'){loanForm();return;}
 if(kind==='bill'){recurringForm();return;}
 const major='Planned';
 openForm('Add planned item',select('Direction','type',choices(['Out','In','Self']),'Out')+
  tagField(major)+amt('Expected amount · COP','amount')+dateField('Due date','date',day)+
  `<div id="endpoints">${endpoints('Out',s.accounts.find(a=>!a.archived)?.id||'?','')}</div>`+notes(''),async d=>{
   const n=amount(d.amount);
   await save(data=>{data.schedules.push({id:uid(),kind:'plan',type:d.type,count:1,before:0,terms:[{start:0,date:d.date,effective:day,amount:n,...resolveFields(data,d,major)}]});});
   done('Schedule saved.');
  },'Save schedule',e=>{if(e.type==='input'&&e.target.name==='type')$('endpoints').innerHTML=endpoints(form.elements.type.value);changeInline(e);});
}
function occurrence(key){
 const id=key.split('/')[0],series=find('schedules',id);
 if(series?.occupation||f.rows.some(row=>row.key===key&&row.payEvent))return occupations.dispatch('occWorkPayout',id);
 const o=slotByKey(s,key);if(!o){if(series?.contracts){closeForm(true);navigate({page:'Obligations',detail:'series',id});}return;}const links=s.links.filter(l=>l.key===key);
 const skipped=s.overrides.some(x=>x.key===key&&x.canceled);
 const billActions=o.kind==='bill'&&(o.remaining>0n||skipped&&!o.inactive)?btn(skipped?'Restore skipped charge':'Skip this charge','skipRecurring',key):'';
 const period=o.periodStart&&o.periodEnd?`<p>Billing period ${fullDate(o.periodStart)} through ${fullDate(o.periodEnd)}</p>`:'';
 openForm(escPlain(tagName(o.tag)),`<p>${fullDate(o.date)} · ${o.type} · ${esc(o.inactive?'Outside active schedule':status(o,day))}</p>`+period+total('Expected amount',o.amount)+total(o.type==='In'?'Received':'Applied payments',o.paid)+total(o.type==='In'?'Outstanding receipt':'Unpaid remainder',o.remaining)+`<p>${esc(label(s,o.from))} → ${esc(label(s,o.to))}</p><small>${esc(o.notes||'')}</small><div class="tools">${o.remaining>0n?btn(o.type==='Out'?'Record payment':o.type==='In'?'Record receipt':'Record transfer','pay',key,'primary')+btn('Link existing movement','link',key)+btn('Edit occurrence','editOcc',key)+(o.type==='Out'?btn('Link an earmark','earmarkOccurrence',key,'text'):'')+btn('Not yet','dismiss'):''}${billActions}${o.remaining&&o.kind==='plan'?btn('Cancel unpaid remainder','cancelOcc',key,'danger'):''}${btn('Open schedule','series',o.id,'text')}</div>`+links.map(l=>mrow(find('moves',l.move))).join(''),null);
}
function escPlain(t){return String(t);}
function moveDetail(id){
 const m=find('moves',id);if(!m)return;const c=mtag(m.tag),links=s.links.filter(l=>l.move===id);
 openForm(tagName(m.tag),total(m.type,m.amount)+`<p>${fullDate(m.date)} · ${m.void?'Voided':'Confirmed'}</p><p>${esc(label(s,m.from))} → ${esc(label(s,m.to))}</p><p>${esc(c.major+' › '+c.sub+' › '+c.name)}</p><small>${esc(m.notes)}</small>${m.unknownDate?note('01/01/2000 · Actual date unknown'):''}${m.estimated?note('Amount estimated from loan terms'):''}${m.cashEffect==='opening'?note('Already reflected in account opening balance'):''}`+
 (links.length?total('Unapplied on this movement',BigInt(m.amount)-links.reduce((v,l)=>v+BigInt(l.amount),0n))+links.map(l=>`<div class="row">${btn('Open occurrence · '+money(l.amount),'occ',l.key,'text')}${btn('Unlink and keep cash','unlink',l.id,'text')}</div>`).join(''):'')+
 reports.movementPanel(m)+occupations.moveLinks(id)+
 `<div class="tools">${!m.void?btn('Edit',m.cashEffect||m.unknownDate?'editHistory':'editMove',id)+btn(m.origin==='payment'?'Reverse payment':'Void movement','voidMove',id,'danger'):btn('Restore cash movement','unvoid',id)}${btn('Delete movement','delete','moves/'+id,'danger')}</div>`,null);
}
function editOcc(key){
 if(s.schedules.find(p=>p.id===key.split('/')[0])?.contracts){loanForm(key.split('/')[0]);return;}
 const o=slotByKey(s,key),p=find('schedules',o.id);
 if(o.kind==='bill'){editRecurring(p,o);return;}
 openForm('Edit '+(o.kind==='debt'?'installment terms':'scheduled item'),pair(amt('Expected amount · COP','amount',inputMoney(o.amount)),dateField('Due date','date',o.date))+tagField(mtag(o.tag).major,o.tag)+`<div id="endpoints">${endpoints(o.type,o.from,o.to)}</div>`+(o.kind!=='plan'?checkbox('Autopay arrangement','autopay',o.autopay):'')+notes(o.notes),async d=>{
  const n=amount(d.amount);check(BigInt(n)>=o.paid,'The amount must cover payments already applied.');
  check(confirm('Apply '+money(n)+' due '+fullDate(d.date)+' to this occurrence?'),'Review your changes.');
  await save(data=>{
   const changes={...resolveFields(data,d,mtag(o.tag).major),date:d.date,amount:n,autopay:!!d.autopay};
   override(data,key,changes);
  });done('Schedule updated.');
 },'Save changes',changeInline);
}
function recurringReferences(data,p,start=0){
 const keys=new Set([...data.overrides,...data.links].map(r=>r.key).filter(key=>key.startsWith(p.id+'/')&&Number(key.split('/')[1])>=start));
 return [...keys].map(key=>slotByKey(data,key)).filter(Boolean).sort((a,b)=>a.date.localeCompare(b.date));
}
function recurringReferencePreview(rows){
 return !rows.length?'':`<details open><summary>Existing exceptions and payments (${rows.length})</summary><ul>${rows.map(o=>`<li>${fullDate(o.date)} · ${o.inactive?'Outside active schedule · ':''}${o.canceled?'Canceled · ':''}${money(o.paid)} settled · ${money(o.remaining)} unpaid</li>`).join('')}</ul></details>`;
}
function preserveRecurringPayment(data,o){
 override(data,o.key,{amount:o.amount,date:o.date,from:o.from,to:o.to,tag:o.tag,autopay:!!o.autopay,notes:o.notes??''});
}
function setFormSection(id,visible){
 const section=$(id);section.hidden=!visible;
 for(const field of section.querySelectorAll('input, select, textarea'))field.disabled=!visible;
}
function editRecurring(p,row=null,fromItem=false){
 const tail=p.terms.at(-1), start=row?.n??tail.start;
 const t=p.terms.filter(x=>x.start<=start).at(-1);
 const base=fromItem?{...t,date:recurringDate(t,start)}:row??t;
 const firstDate=serviceStart(t,base.date), major='Recurring Payments';
 const affected=recurringReferences(s,p,start);
 const allowedFuture=Boolean(row)||!(tail.pause||tail.endDate||tail.endCount!=null||tail.stop!=null);
 const scopes=!fromItem?[
  ['one','This occurrence only'],['future','This and future occurrences']
 ]:allowedFuture?[
  ['future','This and future occurrences'],['classify','Rename or reclassify the series']
 ]:[['classify','Rename or reclassify the paused series']];
 const update=()=>{
  const scope=form.elements.scope.value;
  setFormSection('recurring-change-details',scope!=='classify');
  setFormSection('recurring-one-date',scope==='one');
  setFormSection('recurring-future-settings',scope==='future');
  if(scope==='future')previewCadence(t,start,firstDate, true);
 };
 openForm(fromItem?'Edit recurring payment':'Edit recurring occurrence',select('Apply changes to','scope',scopes,scopes[0][0])+tagField(major,base.tag)+
  `<div id="recurring-change-details">${amt('Expected amount · COP','amount',inputMoney(base.amount))}${endpoints('Out',base.from,base.to)}${checkbox('Autopay arrangement','autopay',base.autopay)}${notes(base.notes)}</div>`+
  `<div id="recurring-one-date">${dateField('Due date','oneDate',base.date)}</div>`+
  `<div id="recurring-future-settings">${cadenceDateField(firstDate,t,'First affected payment due')}${cadenceFields(t)}${recurrencePreview}</div>`+
  (p.terms.some(x=>x.start>start)?note('This and future occurrences replaces later terms. Saved exceptions and payments remain linked.'):'')+
  recurringReferencePreview(affected),async d=>{
   const data=structuredClone(s),series=data.schedules.find(x=>x.id===p.id);
   if(d.scope==='classify'){
    const classified=classify(data,major,d.subId,d.newSub,d.concept,d.tag);
    const previousTags=new Set(series.terms.map(t=>t.tag));
    for(const terms of series.terms)terms.tag=classified;
    for(const exception of data.overrides)if(exception.key.startsWith(p.id+'/')&&previousTags.has(exception.tag))exception.tag=classified;
   }else{
    const n=amount(d.amount);
    check(fromItem||BigInt(n)>=(row?.paid??0n),'The amount must cover payments already applied.');
    const changes={...resolveFields(data,d,major),amount:n,autopay:!!d.autopay};
    if(d.scope==='one'){
     override(data,row.key,{...changes,date:d.oneDate});
    }else{
     const change=cadenceDraft(d,t,start,firstDate), old=p.terms.at(-1);
     const preserved=affected.filter(o=>o.paid>0n&&(fromItem||o.n!==start));
     for(const paid of preserved)preserveRecurringPayment(data,paid);
     const next={...old,...change,...changes,effective:change.date};
     if(next.pauseByDate)next.stop=firstRecurringIndex(next,next.pause);
     else if(next.stop!=null)next.stop=Math.max(next.stop,start);
     series.terms=series.terms.filter(x=>x.start<start);series.terms.push(next);
     if(row&&!fromItem&&data.overrides.some(o=>o.key===row.key)){
      // Changing the series keeps an existing one-off date unless the date field was explicitly edited.
      override(data,row.key,{...changes,date:d.date===firstDate?row.date:change.date});
     }
    }
   }
   await commitPreview(data,'Apply the recurring payment changes shown in the preview?',related(s,'schedules',p.id).movements);
   done('Recurring payment updated.');
  },fromItem?'Review changes':'Save changes',e=>{changeInline(e);if(['scope','date','interval','unit','convention'].includes(e.target.name))update();});
 update();
}
function linkForm(key){
 const o=slotByKey(s,key),eligible=s.moves.filter(m=>!m.void&&m.type===o.type&&(o.type!=='Self'||m.from===o.from&&m.to===o.to)).map(m=>({m,free:BigInt(m.amount)-s.links.filter(l=>l.move===m.id).reduce((v,l)=>v+BigInt(l.amount),0n)})).filter(x=>x.free>0n);
 const score=m=>(m.tag===o.tag?4:0)+(BigInt(m.amount)===o.remaining?2:0)+(m.date===o.date?1:0);eligible.sort((a,b)=>score(b.m)-score(a.m)||Math.abs(new Date(a.m.date)-new Date(o.date))-Math.abs(new Date(b.m.date)-new Date(o.date)));
 if(!eligible.length){openForm('Link existing movement',empty('No compatible movement has an unapplied amount.')+btn('Record a new transaction','pay',key),null);return;}
 openForm('Link existing movement',note('This links recorded cash to the schedule. It does not post a second movement.')+select('Movement','move',eligible.map(({m,free})=>[m.id,fullDate(m.date)+' · '+tagName(m.tag)+' · '+money(free)+' available']))+amt('Amount to apply · COP','amount',inputMoney(eligible[0].free<o.remaining?eligible[0].free:o.remaining))+(o.kind!=='debt'?checkbox('Settle in full at actual amount','full',false):'')+checkbox('Use schedule classification for this movement','reclass',false),async d=>{
  await save(data=>{const m=data.moves.find(x=>x.id===d.move);allocate(data,m,slotByKey(data,key),amount(d.amount),!!d.full);if(d.reclass)m.tag=o.tag;});done('Movement linked. Cash balance preserved.');
 },'Apply payment');
}


function filterForm(){
 const z=route.filters||{},all=[['','All']];
 openForm('Find movements',field('Concept, party or notes','q',z.q)+pair(field('From','from',z.from,'date'),field('Through','until',z.until,'date'))+
 pair(select('Direction','type',all.concat(choices(['In','Out','Self'])),z.type),select('Account','account',all.concat(acOptions(z.account)),z.account))+
 select('Major category','major',all.concat(choices(majors)),z.major)+select('Subcategory','sub',all.concat(choices([...new Set(s.tags.map(x=>x.sub))])),z.sub)+select('Concept','tag',all.concat(s.tags.map(x=>[x.id,x.major+' / '+x.name])),z.tag)+select('Historical records','history',all.concat(choices(['Known date','Unknown date','Opening balance history'])),z.history)+select('Payment status','state',all.concat(choices(['Linked','Unlinked','Voided'])),z.state),async d=>{
 check(!d.from||!d.until||d.from<=d.until,'Start date must precede end date.');closeForm(true);route.filters=d;render();
 },'Apply filters');
}
function catalog(id,party){
 const a=find(party?'parties':'tags',id);
 openForm((a?'Edit ':'Add ')+(party?'external party':'classification'),(party?'':select('Subcategory','subId',s.subcategories.map(c=>[c.id,c.major+' / '+c.name]),a?.subId)+field('Tag color','color',a?.color||'#1d4ed8','color'))+field(party?'Party name':'Concept name','name',a?.name,'text','required')+checkbox('Archived · retain history','archived',a?.archived)+(a?btn('Delete','delete',(party?'parties/':'tags/')+a.id,'danger'):''),async d=>{
  const next=structuredClone(s),table=party?'parties':'tags',sub=next.subcategories.find(x=>x.id===d.subId);
  const v={name:d.name.trim(),archived:!!d.archived,...(party?{}:{major:sub.major,subId:sub.id,sub:sub.name,color:d.color})};
  if(a)Object.assign(next[table].find(x=>x.id===id),v);else next[table].push({id:uid(),...v});
  await commitPreview(next,'Save directory changes?',a?related(s,table,id).movements:[]);done('Directory updated.');
 });
}
async function exportBackup(){
 const rev=record.rev,op=uid();const b=await backup(s);const ok=await saveFile(JSON.stringify(b),'Wallapp-'+day+'.wallapp.json','application/json');
 if(ok){await save((data,w)=>{w.backup={date:b.payload.exportedAt,dataHash:b.integrity.digest,justSaved:true};},rev,op);lastUndo=null;toast('Full backup saved.');}
 else toast('Export started. Verify that the file was saved.');
}
function restoreForm(){
 let preview=null;
 openForm('Restore full backup',note('Choose a Wallapp JSON file. You can inspect it before replacing the current ledger.')+'<label>Local backup file<input type="file" name="file" accept=".json,application/json" required></label><div id="restorepreview"></div>',async ()=>{
  if(!preview){preview=await parseBackup(form.elements.file.files[0]);const c=preview.migratedControls,old=preview.controls;
   const differences=[['Current Balance','current'],['Real Balance','real'],['Obligations','debt'],['Undefined','undefined']]
    .filter(([,k])=>old[k]!==c[k]).map(([name,k])=>total('Original '+name,old[k])+total('Restored '+name,c[k])).join('');
   $('restorepreview').innerHTML=note('Backup version '+preview.schemaVersion+' · exported '+esc(preview.exportedAt)+' · comparison date '+fullDate(preview.comparisonDate))+
    `<p>Replace ledger ${esc(s.id)} (${s.accounts.length} accounts, ${s.moves.length} movements) with ${esc(preview.ledger.id)}.</p><p>${preview.counts.accounts} accounts · ${preview.counts.moves} movements · ${preview.counts.links} allocations</p>`+
    total('Current Balance',c.current)+total('Real Balance',c.real)+total('Obligations',c.debt)+total('Undefined',c.undefined)+
    total('Upcoming',c.upcoming)+total('Overdue',c.overdue)+
    (differences?'<details><summary>Comparison with the original backup calculation</summary>'+differences+'</details>':'')+
    btn('Export current ledger first','export','','text');
   $('actions').querySelector('[type=submit]').textContent='Replace this ledger';return;
  }
  check(confirm('Replace the current Wallapp ledger with this verified backup?'),'Restore canceled. Your ledger is unchanged.');
  await save((_,w)=>{w.data=preview.ledger;w.backup=null;});trail=[];route={page:'Home'};render();done('Backup restored.');
 },'Inspect backup',e=>{if(e.target.name==='file'){preview=null;$('restorepreview').innerHTML='';$('actions').querySelector('[type=submit]').textContent='Inspect backup';}});
}
function pauseResume(id){
 const p=find('schedules',id), t=p.terms.at(-1), resume=Boolean(t.pause), tomorrow=plus(day,1);
 const startDate=resume?(t.pause>day?t.pause:day):tomorrow;
 const referenced=recurringReferences(s,p);
 const proposal=d=>{
  check(dateOK(d.date),'Choose a valid calendar date.');
  const data=structuredClone(s), series=data.schedules.find(x=>x.id===id), active=series.terms.at(-1);
  if(resume){
   const {value,unit}=cadence(t), rule={date:d.date,interval:value,unit,convention:dayConvention(t)};
   const first=cadenceDraft(rule,null,t.stop);
   check(first.date>=day&&first.date>=t.pause,'Choose a due date on or after the pause and today.');
   // Allocate new positions beyond recorded charges so a held or early-paid occurrence keeps its identity.
   const start=referenced.filter(o=>!o.inactive||o.date<first.date).reduce((n,o)=>Math.max(n,o.n+1),t.stop);
   const changed=cadenceDraft(rule,null,start);
   const next={...active,...changed,effective:changed.date};
   delete next.pause;delete next.pauseByDate;delete next.stop;
   if(next.start===active.start)series.terms.pop();
   series.terms.push(next);
   const dates=occurrences(data,day,day).filter(o=>o.id===id&&o.n>=start&&o.date>=first.date&&o.remaining>0n).slice(0,3).map(o=>o.date);
   return {data,dates};
  }
  check(d.date>=tomorrow,'Choose a future date. Today’s charges stay in the ledger.');
  const affected=[];
  series.terms.forEach((terms,i)=>{
   if(terms.pause&&terms.pause<=d.date)return;
   const boundary=firstRecurringIndex(terms,d.date);
   if(boundary<(series.terms[i+1]?.start??Infinity)){
    const first=recurringDate(terms,boundary);
    if(first)affected.push(first);
   }
   Object.assign(terms,{pause:d.date,pauseByDate:true,stop:boundary});
  });
  return {data,dates:affected.sort()};
 };
 const update=()=>{
  try{
   const {dates}=proposal(Object.fromEntries(new FormData(form)));
   if(resume){
    $('recurring-state-preview').textContent=(dates.length?'Next scheduled dates: '+dates.map(fullDate).join(', ')+'.':'No unpaid charges in the resumed schedule.')+' Recorded charges retain their dates and payment links.';
   }else{
    const [first]=dates;
    $('recurring-state-preview').textContent=first?'First ordinary charge held back: '+fullDate(first)+'. Paid and partially paid charges keep their history and remainders.':'No more charges exist in the supported calendar.';
   }
  }catch(e){$('recurring-state-preview').textContent=e.message;}
 };
 openForm(resume?'Resume recurring payments':'Pause recurring payments',
  (resume?cadenceDateField(serviceStart(t,startDate),t,'Next payment due'):dateField('First paused date','date',startDate))+
  '<p id="recurring-state-preview" class="notice" aria-live="polite"></p>'+recurringReferencePreview(referenced),async d=>{
   const {data}=proposal(d);
   await commitPreview(data,resume?'Resume this series on the previewed dates?':'Pause the unpaid schedule on the previewed date?',related(s,'schedules',id).movements);
   done(resume?'Recurring payments resumed.':'Recurring payments paused.');
  },resume?'Resume series':'Pause series',update);
 update();
}
function endRecurring(id){
 const p=find('schedules',id), tomorrow=plus(day,1), referenced=recurringReferences(s,p);
 const minimum=p.terms.reduce((latest,terms,index)=>{
  const boundary=Math.min(firstRecurringIndex(terms,tomorrow),terms.stop??Infinity,p.terms[index+1]?.start??Infinity);
  return boundary>terms.start?Math.max(latest,boundary):latest;
 },referenced.filter(o=>o.date<=day&&!o.inactive).reduce((latest,o)=>Math.max(latest,o.n+1),0));
 const proposal=d=>{
  if(d.finish==='date'){
   check(dateOK(d.date)&&d.date>=day,'Choose today or a future last date.');
   return {endDate:d.date};
  }
  const n=Number(d.limit);
  check(Number.isSafeInteger(n)&&n>0&&n>=minimum,'Enter a positive whole count that includes occurrences already due.');
  const terms=p.terms.findLast(t=>t.start<n);
  check(terms&&dateOK(recurringDate(terms,n-1)),'Choose a count that stays within the supported calendar.');
  return {endCount:n};
 };
 const update=()=>{
  const byDate=form.elements.finish.value==='date';
  setFormSection('end-recurring-date',byDate);setFormSection('end-recurring-count',!byDate);
  try{
   const result=proposal(Object.fromEntries(new FormData(form)));
   const last=byDate?result.endDate:recurringDate(p.terms.findLast(t=>t.start<result.endCount),result.endCount-1);
   $('recurring-state-preview').textContent=(byDate?'Final included date: ':'Date at the selected occurrence limit: ')+fullDate(last)+'. Existing payments and partial remainders stay linked.';
  }catch(e){$('recurring-state-preview').textContent=e.message;}
 };
 openForm('End recurring payments',select('End condition','finish',[['date','End on a date'],['count','End after a count']],'date')+
  `<div id="end-recurring-date">${dateField('Final included date','date',day)}</div><div id="end-recurring-count">${field('Total occurrence count','limit',Math.max(1,minimum+2),'number','required min="1" step="1"')}<small>Counting starts at the first charge and includes skipped occurrences.</small></div>`+
  '<p id="recurring-state-preview" class="notice" aria-live="polite"></p>'+recurringReferencePreview(referenced),async d=>{
   const data=structuredClone(s), result=proposal(d);
   for(const terms of data.schedules.find(x=>x.id===id).terms)Object.assign(terms,result);
   await commitPreview(data,'End the recurring series using this limit?',related(s,'schedules',id).movements);
   done('Recurring series end saved.');
  },'End series',update);
 update();
}
function skipRecurring(key){
 const o=slotByKey(s,key), p=find('schedules',o.id), skipping=!o.canceled;
 openForm(skipping?'Skip recurring charge':'Restore recurring charge',note(fullDate(o.date)+' · '+esc(tagName(o.tag)))+
  total('Already settled',o.paid)+total(skipping?'Unpaid amount to skip':'Unpaid amount to restore',skipping?o.remaining:BigInt(o.amount)-o.paid)+
  '<p>This applies to the selected date.</p>'+recurringReferencePreview(recurringReferences(s,p,o.n).filter(r=>r.n===o.n)),async ()=>{
   await save(data=>override(data,key,{canceled:skipping}));
   done(skipping?'Charge skipped.':'Charge restored.');
  },skipping?'Skip charge':'Restore charge');
}
async function dispatch(a,id){
 if(a.startsWith('report-'))return reports.dispatch(a,id);
 if(a.startsWith('occWork'))return occupations.dispatch(a,id);
 if(await protection.dispatch(a,id))return;
 switch(a){
 case 'loanEdit':loanForm(id);break;
 case 'loanMinimum':case 'loanPayoff':case 'loanOther':paymentForm(id,a);break;
 case 'loanRow':{const [loan,n]=id.split('/');const view=localLoan(loan);const row=view.book.rows.find(r=>r.n===Number(n));openForm('Installment '+(Number(n)+1),total('Scheduled amount',row.amount)+total('Principal',row.principalPart)+total('Interest',row.interest)+total('Fees',row.fee)+total('Unpaid amount',row.remaining)+view.data.links.filter(l=>l.key===id).map(l=>{const m=find('moves',l.move);return m?mrow(m):note('Previously paid before tracking.');}).join(''),null);break;}
 case 'reconcileLoan':reconcileLoan(id);break;
 case 'editHistory':recordHistory(id);break;
 case 'editItem':editScheduleItem(id);break;
 case 'delete':deleteForm(id);break;
 case 'recoverGroup':{const next=structuredClone(s);recover(next,id);await commitPreview(next,'Restore this group and its relationships?');toast('Deletion restored.');break;}
 case 'renameSub':{const sub=find('subcategories',id);openForm('Rename subcategory',field('Subcategory name','name',sub.name,'text','required'),async d=>{const next=structuredClone(s);renameSub(next,id,d.name);await commitPreview(next,'Rename this group everywhere?',related(s,'subcategories',id).movements);done('Subcategory renamed.');});break;}
 case 'undo':{
  check(lastUndo&&record.rev===lastUndo.rev,'A later change has been saved. Open the record to make a correction.');
  const item=lastUndo;await save((_,w)=>{w.data=item.data;},item.rev,uid());lastUndo=null;toast('Last change undone.');break;
 }
 case 'dismiss':closeForm();break;
 case 'go':navigate({page:id});break;
 case 'back':back();break;
 case 'tab':navigate({...route,tab:id});break;
 case 'accounts':navigate({page:'Accounts & Cash'});break;
 case 'account':navigate({page:'Accounts & Cash',id});break;
 case 'debts':navigate({page:'Obligations',tab:'Obligations'});break;
 case 'bills':navigate({page:'Obligations',tab:'Recurring Payments'});break;
 case 'forecast':navigate({page:'Home',detail:'forecast'});break;
 case 'forecastSettings':timeframeForm(true);break;
 case 'upcomingSettings':timeframeForm(false);break;
 case 'queue':navigate({page:'Home',detail:'queue',id});break;
 case 'rowPage':route.listPage=Number(id);render();$('main').focus();break;
 case 'series':if(find('schedules',id)?.occupation)return occupations.dispatch('occWorkPayout',id);if(dialog.open)closeForm(true);navigate({page:'Obligations',detail:'series',id});break;
 case 'point':{
 const p=pointOn(route.page==='Accounts & Cash'?f.operationalPoints:f.points,id);
 if(!p)break;
 const items=p.date===id?p.items:[];
 openForm(fullDate(id),total('End-of-day balance',p.value)+items.map(orow).join('')+(items.length?'':empty('No scheduled changes on this day.'))+Object.entries(p.accounts).map(([k,v])=>total(btn(esc(label(s,k)),'openAccount',k,'text'),v)).join(''),null);break;
 }
 case 'openAccount':closeForm(true);navigate({page:'Accounts & Cash',id});break;
 case 'period':{const [a,b]=range();openForm('Reporting period',pair(dateField('From','from',a),dateField('Through','until',b)),async d=>{check(d.from<=d.until,'Check the date range.');route.start=d.from;route.end=d.until;closeForm(true);render();},'Apply');break;}
 case 'reportHome':{const [reportStart,reportEnd]=range();navigate({page:'Reports',reportStart,reportEnd});break;}
 case 'activity':{const [from,until]=range();const z={from,until};if(id==='Income'||id==='Spending')z.type=id==='Income'?'In':'Out';else if(id==='Net movement')z.excludeSelf=true;else z.tag=id;navigate({page:'Movements',filters:z});break;}
 case 'newMove':movementForm('',id);break;
 case 'editMove':movementForm(id);break;
 case 'movement':moveDetail(id);break;
 case 'editAccount':accountForm(id);break;
 case 'schedule':scheduleForm(id);break;
 case 'toggleSeries':pauseResume(id);break;
 case 'endRecurring':endRecurring(id);break;
 case 'skipRecurring':skipRecurring(id);break;
 case 'recurringMonth':{
  openForm('Choose recurring payment month',field('Calendar month','chosen',route.recurringMonth||day.slice(0,7),'month','required'),async d=>{
   check(dateOK(d.chosen+'-01')&&month(d.chosen+'-01',1),'Choose a supported calendar month.');
   route.recurringMonth=d.chosen;route.monthlyPage=0;closeForm(true);render();
  },'Show commitments');break;
 }
 case 'recurringListPage':{
  const [list,index]=id.split('/');route[list+'Page']=Number(index);render();break;
 }
 case 'occ':return occurrence(id);
 case 'pay':movementForm('','',slotByKey(s,id));break;
 case 'pickOccurrence':if(dirty&&!confirm('Leave this draft to select a scheduled transaction?'))break;openForm('Select scheduled transaction',f.rows.filter(o=>o.remaining).map(orow).join('')||empty('Create a plan, bill or debt in Obligations first.'),null);break;
 case 'editOcc':editOcc(id);break;
 case 'link':linkForm(id);break;
 case 'unlink':case 'voidMove':case 'unvoid':case 'cancelOcc':{
  const msg={unlink:'Keep the actual money movement and reopen the linked remainder?',voidMove:'Reverse the cash effect and release all payment allocations?',unvoid:'Restore the cash effect? Review any payments to link again.',cancelOcc:'Withdraw the unpaid plan remainder? Existing payments will remain.'}[a];
  if(!confirm(msg))break;
  await save(data=>{if(a==='unlink')data.links=data.links.filter(l=>l.id!==id);else if(a==='cancelOcc')override(data,id,{canceled:true});else{data.moves.find(m=>m.id===id).void=a==='voidMove';if(a==='voidMove')data.links=data.links.filter(l=>l.move!==id);}});done('Ledger updated.');break;
 }
 case 'archiveAccount':{
  const ac=find('accounts',id),rows=f.rows.filter(o=>o.remaining&&(o.from===id||o.to===id));
  if(!ac.archived&&rows.length){openForm('Review account commitments',note('Assign another source or destination to the following open items before archiving this account.')+rows.map(orow).join(''),null);break;}
  if(confirm((ac.archived?'Unarchive ':'Archive ')+ac.name+'? Its '+money(f.accounts[id])+' remains in your combined funds.')){await save(data=>data.accounts.find(x=>x.id===id).archived=!ac.archived,record.rev,uid());toast('Account updated.');}break;
 }
 case 'verify':verifyAccount(id);break;
 case 'verificationHistory':{
  const [account,until]=id.split('/');
  if(dialog.open)closeForm(true);
  navigate({page:'Movements',filters:{account,until}});break;
 }
 case 'filters':filterForm();break;
 case 'clear':route.filters={};route.listPage=0;render();break;
 case 'editTag':catalog(id,false);break;
 case 'editParty':catalog(id,true);break;
 case 'zone':openForm('Ledger time zone',field('IANA time zone','zone',s.zone,'text','required'),async d=>{const next=today(d.zone);check(confirm('Ledger date: '+day+' → '+next+'\nNew forecast ends '+windowEnd(next,s.preferences.forecast)+'. Due classifications will follow this date.'),'Time zone unchanged.');await save(data=>data.zone=d.zone);done('Time zone saved.');});break;
 case 'storage':{const stat=await navigator.storage?.estimate?.();openForm('Local storage status',note(stat?.quota?'Estimated profile usage '+Math.round(stat.usage/1024)+' KiB of '+Math.round(stat.quota/1024/1024)+' MiB.':'The browser did not supply a storage estimate.')+'<p>Ledger ID · '+esc(s.id)+'</p><small>Closing Wallapp keeps your committed records in this profile.</small>',null);break;}
 case 'export':{await exportBackup();if(dialog.open)draftRev=record.rev;break;}
 case 'import':restoreForm();break;
 case 'csv':await saveFile(csv(s,(id==='filtered'?filtered:s.moves).filter(m=>!m.void),label,tag),'Wallapp-movements-'+day+'.csv','text/csv');toast('CSV export prepared.');break;
 }
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-action]');if(!b)return;
 if(dialog.open&&['account','go','forecast','queue','accounts'].includes(b.dataset.action))closeForm(true);
 try{await dispatch(b.dataset.action,b.dataset.id||'');}catch(err){if(err.name==='AbortError')return;if(dialog.open)$('error').textContent=err.message;else toast(err.message);}
});
$('menu').onclick=()=>document.body.classList.toggle('menu');$('shade').onclick=()=>document.body.classList.remove('menu');
function verifyAccount(id){
 const ac=find('accounts',id);
 openForm('Verify '+ac.name,dateField('As-of date','date',day)+amt('Counted or bank balance · COP','amount')+'<div id="comparison" role="status"></div>',async d=>{
  const snapshot=comparison(d);
  await save(data=>{
   const account=data.accounts.find(a=>a.id===id);
   (account.verifications??=[]).push({id:uid(),...snapshot});
  });
  done('Balance comparison saved.');
 },'Save comparison',()=>{
  const preview=$('comparison');
  try{
   const v=comparison(Object.fromEntries(new FormData(form))),delta=BigInt(v.observed)-BigInt(v.calculated);
   preview.innerHTML=total('Calculated balance',v.calculated)+total('Observed minus calculated',delta)+
    btn('Open account history','verificationHistory',id+'/'+v.date,'text');
  }catch(e){preview.innerHTML=note(esc(e.message));}
 });
 function comparison(d){
  check(dateOK(d.date)&&d.date>=ac.date&&d.date<=day,'Choose a date from the opening date through today.');
  return {date:d.date,observed:amount(d.amount,true),calculated:String(balance(s,id,d.date))};
 }
}
function cashPreview(next){
 const after=summary(next,day),lines=[];
 for(const [name,a,b] of [['Current Balance',f.current,after.current],['Real Balance',f.real,after.real],['Obligations',f.debt,after.debt]])lines.push(name+': '+money(a)+' → '+money(b));
 for(const id of new Set([...Object.keys(f.accounts),...Object.keys(after.accounts)])){
  const a=f.accounts[id]??0n,b=after.accounts[id]??0n;if(a!==b)lines.push((label(s,id)==='Unspecified'?label(next,id):label(s,id))+': '+money(a)+' → '+money(b));
 }
 return lines.join('\n');
}
function keepList(rows){
 return rows.length?'\nKeep these '+rows.length+' related movements?\n'+rows.map(m=>fullDate(m.date)+' · '+tagName(m.tag)+' · '+money(m.amount)).join('\n'):'';
}
async function commitPreview(next,message,rows=[]){
 validate(next);check(confirm(message+keepList(rows)+'\n\n'+cashPreview(next)),'Review canceled. Your draft is still open.');
 await save((_,wrap)=>{wrap.data=next;},dialog.open?draftRev:record.rev,dialog.open?operation:uid(),true);
}
function localLoan(id){
 const data=structuredClone(s),p=data.schedules.find(x=>x.id===id);convertLegacy(data,p);return {data,p,book:loanBook(data,p)};
}
function loanPage(p){
 const view=localLoan(p.id),b=view.book,c=view.p.contracts.at(-1),t=p.terms.at(-1),q=payoff(view.data,view.p,day);
 const overdue=b.rows.filter(x=>x.date<=day).reduce((v,x)=>v+x.remaining,0n);
 const actions=btn('Edit loan','loanEdit',p.id)+btn('Delete loan','delete','schedules/'+p.id,'danger');
 const history=related(s,'schedules',p.id).movements;
 const payment=b.next?`<div class="tools">${btn('Pay minimum · '+money(b.next.remaining),'loanMinimum',p.id,'primary')}${btn('Pay off today','loanPayoff',p.id)}${btn('Pay another amount','loanOther',p.id)}</div>`:note('Loan settled.');
 const table=`<div class="scroll"><table><thead><tr>${['Installment / date','Opening','Principal / contract','Interest','Fees','Scheduled','Applied','Closing'].map(x=>'<th>'+x+'</th>').join('')}</tr></thead><tbody>${b.rows.map(o=>`<tr><td>${btn('#'+(o.n+1)+' · '+shortDate(o.date),'loanRow',o.key,'text')}</td>${[o.opening,o.principalPart,o.interest,o.fee,o.amount,o.paid,o.ending].map(n=>`<td>${money(n)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
 return title(esc(tagName(t.tag)),esc(label(s,t.to))+' · '+(c.mode==='fixed'?'Fixed-rate monthly loan':'Lender schedule'),actions)+panel('Loan balance','As of '+fullDate(day),total(c.mode==='manual'?'Unpaid contractual balance':'Outstanding principal',b.outstanding)+total('Remaining scheduled payments',b.scheduled)+total('Due through today',overdue)+total('Estimated payoff today',q.total)+payment)+
 panel('Repayment schedule',b.closed?'Closed by payoff':b.next?'Next installment · '+fullDate(b.next.date):'Paid in full',table)+
 panel('Payments and terms','Actual movements and effective contract history',history.map(mrow).join('')+view.p.contracts.map(c=>`<div class="row"><div><strong>${fullDate(c.effective)}</strong><small>From installment ${c.start+1} · ${c.count} monthly installments · EM ${Number(c.rate)/1e10}%</small></div></div>`).join('')+(p.revisions||[]).map(r=>`<details><summary>${esc(r.date)} · ${esc(r.reason)}</summary><p>${esc(r.description)}</p><pre class="wrap">${esc(JSON.stringify(r.previous,null,2))}</pre></details>`).join(''))+
 panel('Statement reconciliation','Compare the lender’s dated figure with Wallapp.',btn('Compare statement','reconcileLoan',p.id)+(p.statements||[]).map(x=>`<div class="row">${fullDate(x.date)} · ${money(x.value)} · Difference ${money(x.difference)}</div>`).join(''));
}
function historyFields(paid,data,p,previous={}){
 const rows=loanBook(data,p).rows,existing=data.links.filter(l=>l.key.startsWith(p.id+'/')&&!l.kind);
 const rendered=[];
 for(let n=0;n<paid;n++){
  const r=rows[n];check(r,'Check the number of prior installments.');
  const priorLink=existing.find(l=>l.key===r.key),history=priorLink&&data.moves.find(m=>m.id===priorLink.move);if(priorLink&&(!priorLink.historicalFull||!history?.cashEffect))continue;
  const available=s.moves.filter(m=>!m.void&&m.type==='Out'&&BigInt(m.amount)>s.links.filter(l=>l.move===m.id).reduce((v,l)=>v+BigInt(l.amount),0n));
  const k='h'+n;const initial={...previous};if(history){initial[k+'Date']??=history.unknownDate?'':history.date;initial[k+'Amount']??=history.estimated?'':inputMoney(history.amount);initial[k+'Cash']??=history.cashEffect;initial[k+'From']??=history.from;}
  rendered.push(`<fieldset><legend>Installment ${n+1} · ${money(r.amount)}</legend>`+
   pair(field('Actual date (optional)',k+'Date',initial[k+'Date'],'date'),field('Actual amount · COP (optional)',k+'Amount',initial[k+'Amount']))+
   select('Cash treatment',k+'Cash',[['opening','Already reflected in opening balance'],['posted','Deduct from the paying account'],...available.map(m=>[m.id,'Link '+fullDate(m.date)+' · '+tagName(m.tag)+' · '+money(m.amount)])],initial[k+'Cash'])+
   select('Paying account',k+'From',acOptions(initial[k+'From']),initial[k+'From']??r.from)+'</fieldset>');
 }
 return rendered.length?'<details><summary>Add or review the dates and amounts already paid</summary>'+note('Leave details blank to use 01/01/2000, “Actual date unknown”, and the estimated installment amount. Historical entries default to cash already reflected in the opening balance.')+rendered.join('')+'</details>':'';
}
function loanForm(id){
 const original=find('schedules',id),baseline=original?localLoan(id):null,base=baseline?.p,c=base?.contracts[0],t=original?.terms.at(-1);
 const paid=baseline?.book.rows.filter(r=>r.paid>0n&&r.remaining===0n).length||0;
 const defaults=base?.contracts.at(-1);
 let shownHist='',lastEditMode='';
 const loanMode=[['fixed','Calculate from terms'],['manual','Enter lender’s schedule']];
 openForm(original?'Edit loan conditions':'Add loan',tagField('Obligations',t?.tag)+
 (original?select('Reason for edit','scope',[['original','Correct original terms'],['new','Renegotiate from an effective date']]):'')+
 select('Calculation method','method',loanMode,c?.mode??'fixed')+
 pair(amt('Original principal · COP','principal',base?inputMoney(base.principal):''),field('Number of installments','count',c?.count??12,'number','required min="1" max="1200"'))+
 pair(field('Effective annual rate % · EA','ea',c?String(100*Math.expm1(12*Math.log1p(Number(c.rate)/1e12))).slice(0,15):'','number','step="any" min="0"'),field('Effective monthly rate % · EM','em',c?Number(c.rate)/1e10:'','number','step="any" min="0"'))+
 pair(dateField('First installment due date','firstDate',c?.date??day),dateField('Terms effective date','effective',c?.effective??day))+
 pair(field('Insurance / fee per month · COP','fee',c?inputMoney(c.fee):'0'),field('Installments already paid','prior',paid,'number','min="0" max="1200"'))+
 `<div id="manualTerms"><label>Lender amounts · COP, one per line<textarea name="manual">${esc(c?.amounts?.map(inputMoney).join('\n')??'')}</textarea></label><small>One amount repeats for the entire term. Enter one per installment for an irregular schedule.</small></div>`+
 field('Lender’s stated installment · COP (optional)','statementPayment',base?.statementPayment?inputMoney(base.statementPayment):'')+
 `<div id="endpoints">${endpoints('Out',t?.from??s.accounts.find(x=>!x.archived)?.id??'?',t?.to??'')}</div>`+checkbox('Autopay arrangement','autopay',t?.autopay)+notes(t?.notes)+
 '<div id="calculated"></div><div id="histories"></div>',async d=>{
  const {next,p,contract}=build(d,true);const prior=Number(d.prior||0);
  check(Number.isInteger(prior)&&prior>=0&&prior<=p.count,'Prior installment count is outside the schedule.');
  if(d.scope!=='new')for(let n=0;n<prior;n++){
   const key=p.id+'/'+n,priorLink=next.links.find(l=>l.key===key&&!l.kind),existing=priorLink&&next.moves.find(m=>m.id===priorLink.move);if(priorLink&&(!priorLink.historicalFull||!existing?.cashEffect))continue;
   const r=loanBook(next,p).rows.find(o=>o.n===n);check(r,'This installment falls beyond the revised term.');
   const k='h'+n,treatment=d[k+'Cash']??'opening',when=d[k+'Date'];
   check(!when||when<=day,'A historical payment must be dated today or earlier.');
   if(existing&&['opening','posted'].includes(treatment)){
    const actual=d[k+'Amount']?amount(d[k+'Amount']):priorLink.amount;
    Object.assign(existing,{date:when||'2000-01-01',unknownDate:!when,amount:actual,estimated:!d[k+'Amount'],cashEffect:treatment,from:d[k+'From']||existing.from});priorLink.amount=actual;continue;
   }
   if(existing){next.links=next.links.filter(l=>l.id!==priorLink.id);if(!next.links.some(l=>l.move===existing.id))next.moves=next.moves.filter(m=>m.id!==existing.id);}
   importedPayment(next,p,r,{date:when,amount:d[k+'Amount']?amount(d[k+'Amount']):null,from:d[k+'From']||p.terms[0].from,cash:treatment==='posted',move:['opening','posted'].includes(treatment)?null:treatment});
  }
  const b=loanBook(next,p);await commitPreview(next,`Save ${contract.count} installments? Remaining balance ${money(b.outstanding)}. Next payment ${money(b.next?.remaining??0)}.`,original?related(s,'schedules',id).movements:[]);
  done('Loan saved.');navigate({page:'Obligations',detail:'series',id:p.id});
 },'Review and save',e=>{
  changeInline(e);const d=Object.fromEntries(new FormData(form)),el=form.elements;
  if(e.target.name==='scope'&&lastEditMode!==d.scope){
   lastEditMode=d.scope;const isNew=d.scope==='new',initial=isNew?defaults:c;
   el.firstDate.value=isNew?(baseline.book.next?.date||day):c.date;el.effective.value=isNew?day:c.effective;
   el.count.value=isNew?baseline.book.rows.filter(o=>o.remaining>0n).length:c.count;
   el.em.value=Number(initial.rate)/1e10;el.ea.value='';el.prior.disabled=isNew;el.principal.readOnly=isNew;
  }
  if(e.type==='input'&&['ea','em'].includes(e.target.name)&&el[e.target.name].value!==''){const other=e.target.name==='ea'?'em':'ea';if(el[other].dataset.auto==='1'){el[other].value='';}el[e.target.name].dataset.auto='0';}
  recalc();
 });
 function build(d,final){
  const next=structuredClone(s),p=original?convertLegacy(next,next.schedules.find(x=>x.id===id)):{id:uid(),kind:'debt',type:'Out',before:0,terms:[],contracts:[],revisions:[]};
  const book=original?loanBook(next,p):null,isRevision=d.scope==='new';
  const scopeStart=isRevision?(book.rows.find(o=>o.remaining>0n&&o.paid===0n&&o.date>=d.effective)?.n):0;
  check(Number.isInteger(scopeStart),'Choose an effective date with a future unpaid installment.');
  const count=Number(d.count),principal=amount(d.principal),mode=d.method,r=mode==='fixed'?rates(d.ea,d.em):rates('0','0');
  const contract={start:scopeStart,count,mode,date:d.firstDate,effective:d.effective,rate:r.units,fee:amount(d.fee||'0',true)};
  if(mode==='manual'){let amounts=d.manual.trim().split(/\r?\n/).filter(Boolean).map(x=>amount(x));if(amounts.length===1&&count<=1200)amounts=Array(count).fill(amounts[0]);contract.amounts=amounts;}
  validateContract(contract);
  if(isRevision){
   check(mode===p.contracts[0].mode,'Keep the loan calculation method when renegotiating.');check(contract.date>=contract.effective,'First revised payment must be on or after the effective date.');
   check(!next.links.some(l=>l.key.startsWith(p.id+'/')&&Number(l.key.split('/')[1])>=scopeStart),'The revision would change paid installments. Select a later effective date.');
  }
  if(original&&final)(p.revisions??=[]).push({date:day,reason:isRevision?'Renegotiation':'Correction',description:'Previous terms and principal',previous:{principal:p.principal,contracts:structuredClone(p.contracts),terms:structuredClone(p.terms)}});
  const info=final?resolveFields(next,{...d},'Obligations'):{tag:t?.tag??s.tags.find(x=>x.major==='Obligations')?.id,from:d.from,to:d.to,notes:d.notes};
  p.principal=isRevision?p.principal:principal;p.statementPayment=d.statementPayment?amount(d.statementPayment):'';
  p.contracts=isRevision?[...p.contracts.filter(x=>x.start<scopeStart),contract]:[contract,...p.contracts.filter(x=>x.start>0)];
  const term={...info,autopay:!!d.autopay,start:scopeStart,date:d.firstDate,amount:mode==='fixed'?String(installment(p.principal,count,r.units)):contract.amounts[0]};
  p.terms=isRevision?[...p.terms.filter(x=>x.start<scopeStart),term]:[term,...p.terms.filter(x=>x.start>0)];
  p.final=p.terms.at(-1).amount;p.count=p.contracts.at(-1).start+p.contracts.at(-1).count;
  if(!original)next.schedules.push(p);return {next,p,contract};
 }
 function recalc(){
  const d=Object.fromEntries(new FormData(form));$('manualTerms').hidden=d.method!=='manual';
  try{const {next,p,contract}=build(d,false),b=loanBook(next,p),row=b.rows.find(o=>o.n===contract.start);
   const monthly=Number(contract.rate)/1e10;const annual=100*Math.expm1(12*Math.log1p(monthly/100));
   $('calculated').innerHTML=note(`Calculated installment <strong>${money(row?.amount??0)}</strong> · EA ${annual.toFixed(5)}% · EM ${monthly.toFixed(6)}%`+(p.statementPayment?' · Statement difference '+money(BigInt(p.statementPayment)-BigInt(row?.amount??0)):''));
   const count=Number(d.prior||0),key=[d.scope,d.prior,d.count,row?.amount,d.from].join('/');if(shownHist!==key){shownHist=key;$('histories').innerHTML=d.scope!=='new'&&Number.isInteger(count)&&count>0&&count<=p.count?historyFields(count,next,p,d):'';}
  }catch(err){$('calculated').innerHTML=note(esc(err.message));}
 }
 recalc();
}

function paymentForm(id,which){
 const {p,book}=localLoan(id),next=book.next;if(!next){openForm('Loan settled',note('This loan has no pending payments.'),null);return;}
 const q=payoff(localLoan(id).data,p,day),mode=which==='loanMinimum'?'regular':which==='loanPayoff'?'payoff':'term';
 const available=s.moves.filter(m=>!m.void&&m.type==='Out'&&BigInt(m.amount)>s.links.filter(l=>l.move===m.id).reduce((v,l)=>v+BigInt(l.amount),0n));
 openForm(which==='loanMinimum'?'Pay minimum':which==='loanPayoff'?'Pay off loan':'Pay another amount',
 note('Next installment · '+fullDate(next.date)+' · '+money(next.remaining))+
 (which==='loanOther'?select('Apply payment as','action',[['regular','Partial installment'],['term','Extra principal · reduce installment count'],['payment','Extra principal · reduce installment amount']],'term'):'')+
 select('Record or link','move',[['','Record a new outgoing movement'],...available.map(m=>[m.id,'Link '+fullDate(m.date)+' · '+tagName(m.tag)+' · '+money(m.amount)])])+
 pair(dateField('Payment date','date',day),select('Paying account','from',acOptions(next.from),next.from))+
 (mode==='payoff'?checkbox('Use lender’s exact payoff quote','quote',false)+field('Additional payoff charges · COP','charges','0'):'')+
 amt(mode==='payoff'?'Payoff amount · COP':'Actual payment · COP','value',mode==='payoff'?inputMoney(q.total):which==='loanMinimum'?inputMoney(next.remaining):'')+
 (which==='loanOther'?field('Portion applied to scheduled installments · COP','regular','0'):'')+
 notes('')+'<div id="paymentPreview"></div>',async d=>{
  const {data,result,move,detail}=build(d);await commitPreview(data,'Record '+money(d.valueMinor)+' · '+detail+'?'+(d.quote?' This closes the loan using the lender’s quote.':''));
  done(result.closed?'Loan paid off.':'Payment recorded.',btn('View movement','movement',move.id,'text'));
 },'Confirm payment',e=>{
  const el=form.elements;if(e.target.name==='move'&&el.move.value){const m=find('moves',el.move.value);el.date.value=m.date;el.from.value=m.from;}
  redraw();
 });
 function build(d){
  const data=structuredClone(s),loan=convertLegacy(data,data.schedules.find(x=>x.id===id)),action=d.action||mode,quote=!!d.quote;
  check(dateOK(d.date)&&d.date<=day,'Choose an actual payment date through today.');
  const charges=amount(d.charges||'0',true),calc=payoff(data,loan,d.date);
  const value=mode==='payoff'&&!quote?String(calc.total+BigInt(charges)):amount(d.value);
  const regular=action==='regular'?value:amount(d.regular||'0',true);
  const move=d.move?data.moves.find(m=>m.id===d.move):{id:uid(),type:'Out',origin:'payment',owner:id,tag:next.tag,amount:value,date:d.date,from:d.from,to:next.to,notes:d.notes,void:false};
  if(!d.move)data.moves.push(move);
  const result=loanPayment(data,loan,{action,value,regular,date:d.date,charges,quote,move});
  d.valueMinor=value;const detail=action==='payoff'?'Full payoff':action==='regular'?'Installment payment':action==='term'?'Reduce term':'Reduce installment';
  return {data,result,move,detail,calc,value};
 }
 function redraw(){
  const el=form.elements,d=Object.fromEntries(new FormData(form));
  if(el.regular)el.regular.closest('label').hidden=d.action==='regular';
  el.from.disabled=!!d.move;
  if(mode==='payoff'){const calc=payoff(localLoan(id).data,p,d.date||day);if(!d.quote){try{el.value.value=inputMoney(calc.total+BigInt(amount(d.charges||'0',true)));}catch{}}el.value.readOnly=!d.quote;}
  try{const {result,calc,value}=build(Object.fromEntries(new FormData(form)));
   $('paymentPreview').innerHTML=(mode==='payoff'?note('Payoff estimate uses linear accrual over each actual calendar-month period. Manual schedules use their unpaid contract total. Use the lender quote for its exact settlement.')+total('Principal / contractual balance',calc.principal)+total('Accrued interest',calc.interest)+total('Due fees',calc.fees):'')+
    total('Balance after this payment',result.outstanding)+total('Next unpaid amount before',next.remaining)+total('Next unpaid amount after',result.next?.remaining??0)+`<p>Final payment ${fullDate(book.last.date)} → ${result.last?fullDate(result.last.date):'Settled'}</p>`+(p.contracts[0].mode==='fixed'?total('Projected financing costs avoided (interest and fees)',book.scheduled-result.scheduled-BigInt(value)):'')+
    (which==='loanOther'?strategyComparison(d):'');
  }catch(err){$('paymentPreview').innerHTML=note(esc(err.message));}
 }
 function strategyComparison(d){
  if(p.contracts[0].mode==='manual')return note('The lender schedule supplies contractual amounts. Revised installment amounts, dates and financing costs require the lender’s revised terms.');
  const rows=[['term','Reduce installment count'],['payment','Reduce installment amount']].map(([action,name])=>{
   try{
    const {result}=build({...d,action,regular:d.regular??'0'});
    return `<tr><th scope="row">${name}</th><td>${money(result.next?.remaining??0n)}</td><td>${result.last?fullDate(result.last.date):'Settled'}</td><td>${money(result.scheduled-result.outstanding)}</td></tr>`;
   }catch(e){return `<tr><th scope="row">${name}</th><td colspan="3">${esc(e.message)}</td></tr>`;}
  });
  return '<div class="scroll"><table><caption>Compare the same payment</caption><thead><tr><th>Strategy</th><th>Next installment</th><th>Final due date</th><th>Remaining modeled interest and fees</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
 }
 redraw();
}
function reconcileLoan(id){
 const {p,data}=localLoan(id);
 openForm('Reconcile loan statement',dateField('Statement date','date',day)+amt('Lender principal or remaining contract balance · COP','value')+'<div id="reconcilePreview"></div>',async d=>{
  const v=amount(d.value,true);check(BigInt(v)>=0n&&d.date<=day,'Enter a nonnegative balance and a past or current statement date.');
  const difference=String(BigInt(v)-loanBook(data,p,d.date).outstanding);
  await save(next=>{const loan=next.schedules.find(x=>x.id===id);(loan.statements??=[]).push({date:d.date,value:v,difference});});
  done('Statement comparison saved. Cash and debt are unchanged.');
 },'Save comparison',()=>{
  try{const d=Object.fromEntries(new FormData(form)),calc=loanBook(data,p,d.date).outstanding;
   $('reconcilePreview').innerHTML=total('Calculated balance',calc)+total('Statement minus calculated',BigInt(amount(d.value,true))-calc);}
  catch{$('reconcilePreview').textContent='Enter the statement amount and date.';}
 });
}
function deleteForm(ref){
 const [table,id]=ref.split('/'),obj=s[table].find(x=>x.id===id),name=obj.name||tagName(obj.terms?.at(-1)?.tag??obj.tag);
 const dep=related(s,table,id),shared=dep.movements.filter(m=>s.links.some(l=>l.move===m.id&&!dep.schedules.has(l.key.split('/')[0])));
 const protections=protectionDependencies(s,table,id);
 const accountOpts=s.accounts.filter(a=>a.id!==id&&!a.archived).map(a=>[a.id,'Reassign schedules to '+a.name]);
 const subOpts=s.subcategories.filter(c=>c.id!==id&&c.major===obj.major).map(c=>[c.id,'Move records to '+c.name]);
 openForm('Delete '+name,note('Review linked records and both sides of any transfer. Deleted records can be recovered in Data & Settings.')+
 (table==='accounts'?select('Future schedules','reassign',[['','Delete associated schedules'],...accountOpts]):'')+
 (table==='subcategories'?select('Related records','reclass',[['','Delete related records'],...subOpts]):'')+
 (shared.length?select('Shared payments','shared',[['links','Keep shared cash movement and remove this item’s allocation'],['whole','Delete whole shared movement and reopen its other allocations']])+`<p>${shared.map(m=>esc(tagName(m.tag))+' · '+money(m.amount)+' · '+s.links.filter(l=>l.move===m.id).map(l=>esc(tagName(s.schedules.find(p=>p.id===l.key.split('/')[0])?.terms.at(-1).tag))).join(', ')).join('<br>')}</p>`:'')+
 (protections.budgets.length||protections.earmarks.length?note('Review protection for '+[...protections.budgets,...protections.earmarks].map(p=>esc(p.name)).join(', ')+'.'):'')+
 '<div id="deletePreview"></div>',async d=>{
  const {next}=preview(d);await commitPreview(next,'Delete '+name+' and the records shown in the preview?');done('Deleted. Available in the recovery bin.');navigate({page:table==='schedules'?'Obligations':table==='accounts'?'Accounts & Cash':'Data & Settings'});
 },'Confirm deletion',redraw);
 function preview(d){const next=structuredClone(s),changes=deleteItem(next,table,id,{reassign:d.reassign,reclass:d.reclass,wholeShared:d.shared==='whole',name});validate(next);return {next,changes};}
 function redraw(){try{const {next,changes}=preview(Object.fromEntries(new FormData(form)));
  $('deletePreview').innerHTML=note(esc(cashPreview(next)).replaceAll('\n','<br>'))+'<details open><summary>Affected records ('+changes.length+')</summary>'+changes.map(c=>{
   const x=c.before??c.after;let caption=x.name??x.key??x.id??x.move;
   if(c.table==='moves')caption=fullDate(x.date)+' · '+tagName(x.tag)+' · '+money(x.amount)+' · '+label(s,x.from)+' → '+label(s,x.to);
   if(c.table==='schedules')caption=tagName(x.terms.at(-1).tag);
   return `<div>${esc(c.before?(c.after?'Update':'Remove'):'Create')} · ${esc(c.table)} · ${esc(caption)}</div>`;
  }).join('')+'</details>';}catch(e){$('deletePreview').innerHTML=note(esc(e.message));}}
 redraw();
}
function binPanel(){
 return panel('Recovery bin','Restore a deletion together with its related records.',s.bin.length?s.bin.slice().reverse().map(b=>`<div class="row"><div class="grow"><strong>${esc(b.name)}</strong><small>${esc(b.date.slice(0,10))} · ${b.changes.length} records</small></div>${btn('Restore group','recoverGroup',b.id)}</div>`).join(''):empty('No deleted records.'));
}
function subPanel(){
 return panel('Subcategories','A shared name across all concepts in a group.',`<details><summary>Manage ${s.subcategories.length} subcategories</summary>${s.subcategories.map(c=>`<div class="row"><div class="grow">${esc(c.major+' › '+c.name)}</div>${btn('Rename','renameSub',c.id)}${btn('Delete','delete','subcategories/'+c.id,'danger')}</div>`).join('')}</details>`);
}
function recordHistory(id){
 const m=find('moves',id),link=s.links.find(l=>l.move===id&&l.historicalFull);
 openForm('Edit historical installment',dateField('Recorded date','date',m.date)+checkbox('Actual date unknown · use 01/01/2000','unknown',m.unknownDate)+amt('Payment amount · COP','amount',inputMoney(m.amount))+checkbox('Amount estimated from terms','estimated',m.estimated)+select('Cash treatment','cash',[['opening','Already reflected in opening balance'],['posted','Deduct from account']],m.cashEffect)+select('Paying account','from',acOptions(m.from),m.from),async d=>{
  const next=structuredClone(s),v=next.moves.find(x=>x.id===id);const n=amount(d.amount);
  check(n===m.amount||next.links.filter(l=>l.move===id).length<=1,'Review split allocations before changing the amount.');
  Object.assign(v,{amount:n,date:d.unknown?'2000-01-01':d.date,unknownDate:!!d.unknown,estimated:!!d.estimated,cashEffect:d.cash,from:d.from});check(v.date<=day,'Choose an actual date through today.');
  if(link)next.links.find(l=>l.id===link.id).amount=n;await commitPreview(next,'Update historical payment?', [m]);done('Historical payment updated.');
 },'Review change');
}

function editScheduleItem(id){
 const item=find('schedules',id);if(item.kind==='debt'){loanForm(id);return;}
 if(item.kind==='bill'){
  const t=item.terms.at(-1), upcoming=f.rows.filter(o=>o.id===id&&o.n>=t.start&&o.date>=day&&o.remaining>0n);
  const first=upcoming.reduce((a,o)=>!a||o.n<a.n?o:a,null);
  editRecurring(item,first,true);return;
 }
 const base=slotByKey(s,id+'/0');
 openForm('Edit planned item',tagField('Planned',base.tag)+pair(amt('Expected amount · COP','amount',inputMoney(base.amount)),dateField('Due date','date',base.date))+
 select('Direction','type',choices(['Out','In','Self']),item.type)+
 `<div id="endpoints">${endpoints(item.type,base.from,base.to)}</div>`+notes(base.notes),async d=>{
  const data=structuredClone(s),p=data.schedules.find(x=>x.id===id),n=amount(d.amount),info=resolveFields(data,d,'Planned');
  check(!base.paid||d.type===p.type,'Review existing payments before changing the direction.');p.type=d.type;
  Object.assign(p.terms[0],info,{amount:n,date:d.date});override(data,id+'/0',{...info,amount:n,date:d.date});
  await commitPreview(data,'Save item changes and keep its payment history?',related(s,'schedules',id).movements);done('Item updated.');
 },'Review changes',e=>{if(e.type==='input'&&e.target.name==='type')$('endpoints').innerHTML=endpoints(e.target.value);changeInline(e);});
}
function financeCosts(a,b){
 const byMove=new Map();
 for(const p of s.schedules.filter(p=>p.contracts))for(const [id,n] of loanBook(s,p).costs)byMove.set(id,(byMove.get(id)??0n)+n);
 return s.moves.filter(m=>!m.void&&!m.unknownDate&&m.date>=a&&m.date<=b&&byMove.get(m.id)>0n).map(m=>({m,cost:byMove.get(m.id)}));
}

async function init(){
 try{setState(await openStore());render();
 if('BroadcastChannel' in window){channel=new BroadcastChannel('wallapp-updates');channel.onmessage=async()=>{await refresh();if(dialog.open&&editing)$('error').textContent='The ledger changed. Reopen this draft to review the latest values.';};}
 window.addEventListener('focus',()=>refresh().catch(e=>toast(e.message)));
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh().catch(e=>toast(e.message));});
 setInterval(()=>{if(today(s.zone)!==day)refresh().catch(e=>toast(e.message));},1000);
 }catch(e){$('main').innerHTML=panel('Local ledger could not open','',note(esc(e.message))+'<p>Use your usual browser profile and Wallapp address. Allow site storage, check free space and reopen. Do not clear site data.</p>');}
}
init();

