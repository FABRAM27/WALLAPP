import {majors,uid,check,today,dateOK,plus,month,amount,inputMoney,money,blank,label,tag,slotByKey,occurrences,override,balance,summary,status,allocate} from './model.js';
import {openStore,transaction,backup,parseBackup,csv,saveFile} from './store.js';

const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={home:'M3 10 12 3l9 7v11h-6v-7H9v7H3z',moves:'M3 7h16m-4-4 4 4-4 4M21 17H5m4-4-4 4 4 4',debt:'M5 3h14v18l-3-2-4 2-4-2-3 2zM8 8h8M8 12h5',wallet:'M3 6h15v3H4V6l13-3v3M3 8h18v12H3zM16 13h5v3h-5z',settings:'M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6',trend:'M3 17l6-6 4 3 8-9m-6 0h6v6',calendar:'M3 6h18v15H3zM7 3v6m10-6v6M3 11h18',plus:'M12 5v14M5 12h14',clock:'M12 2a10 10 0 1 0 .01 0M12 6v7l4 2',pie:'M12 3v9h9M9 4a9 9 0 1 0 11 11',in:'M18 5 6 17M6 8v9h9',out:'M6 18 18 6M9 6h9v9'};
const icon=k=>`<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]||paths.wallet}"/></svg>`;
const pages={Home:'home',Movements:'moves',Obligations:'debt','Accounts & Cash':'wallet','Data & Settings':'settings'};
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
const find=(table,id)=>s[table].find(x=>x.id===id);
const mtag=id=>tag(s,id);
const tagName=id=>mtag(id)?.name??'Unknown';
const mrow=m=>`<div class="row"><span class="tile ${m.type==='In'?'green':''}">${icon(m.type==='Self'?'moves':m.type.toLowerCase())}</span><div class="grow"><strong>${esc(tagName(m.tag))}</strong><small>${m.type} · ${fullDate(m.date)}${m.void?' · Voided':''}</small></div><strong>${m.type==='Out'?'−':m.type==='In'?'+':''}${money(m.amount)}</strong>${btn('Details','movement',m.id,'text')}</div>`;
function orow(o){
 const p=f.points.find(p=>p.date===(o.date<day?day:o.date)),source=o.type==='In'?o.to:o.from;
 const warning=o.remaining>0n?(source==='?'?'Payment source not assigned':o.date>f.end?'Outside 30-day forecast':p?.accounts[source]<0n?'Account shortfall '+money(-p.accounts[source]):''):'';
 return `<div class="row"><div class="grow"><strong>${esc(tagName(o.tag))}</strong><small>${fullDate(o.date)} · ${o.type} · ${esc(label(s,source))}</small>${warning?btn(esc(warning),'account',source,'text'):''}</div><div class="right"><strong>${money(o.remaining||o.paid||o.amount)}</strong><small class="${o.remaining&&o.date<day?'over':o.remaining?'':'good'}">${esc(status(o,day))}</small></div>${btn('Details','occ',o.key,'text')}</div>`;
}
function navigate(next,remember=true){if(remember)trail.push({route:structuredClone(route),scroll:scrollY});route=next;document.body.classList.remove('menu');render();window.scrollTo(0,0);}
function back(){const prev=trail.pop();if(prev){route=prev.route;render();window.scrollTo(0,prev.scroll);}else navigate({page:'Home'},false);}
function toast(t,action=''){clearTimeout(toastTimer);$('toast').innerHTML=esc(t)+action;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,8000);}
function setState(r){record=r;s=r.data;day=today(s.zone);f=summary(s,day);}
async function refresh(){setState(await transaction(null,null));render();}
let lastUndo=null;
async function save(edit,rev=draftRev,op=operation){
 const before=record;const r=await transaction(rev,wrap=>edit(wrap.data,wrap),op);
 lastUndo=before.data.id===r.data.id?{rev:r.rev,data:before.data}:null;
 setState(r);channel?.postMessage('changed');render();
}
function openForm(t,body,saveFn,buttons='Save',change=null){
 dialogOrigin=document.activeElement;draftRev=record.rev;operation=uid();editing=!!saveFn;dirty=false;dialogSave=saveFn;dialogChange=change;
 $('dialogtitle').textContent=t;$('fields').innerHTML=body;$('error').textContent='';
 $('actions').innerHTML=btn('Close','dismiss','','quiet')+(saveFn?`<button type="submit" class="primary">${esc(buttons)}</button>`:'');
 if(!dialog.open)dialog.showModal();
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
 return `<div class="cards">${card('Current Balance',f.current,'Owned today','accounts','wallet','lead')}${card('Real Balance',f.real,'Projected over the next 30 days','forecast','trend','green')}${card('Obligations',f.debt,'Outstanding installment debt','debts','debt','purple')}</div>`;
}
function curve(){
 const vals=f.points.map(p=>p.value),low=vals.reduce((a,b)=>a<b?a:b),high=vals.reduce((a,b)=>a>b?a:b);
 const xy=vals.map((v,i)=>`${i*600/29},${high===low?72:120-Number((v-low)*100n/(high-low))}`);
 return `<svg class="spark" viewBox="0 0 600 145" preserveAspectRatio="none" role="img" aria-label="Projected daily balances. Open forecast for the full data table."><defs><linearGradient id="wash" x2="0" y2="1"><stop stop-color="#6f95ff" stop-opacity=".35"/><stop offset="1" stop-color="#eaf1ff" stop-opacity=".15"/></linearGradient></defs>${[26,72,120].map(y=>`<path d="M0 ${y}H600" stroke="#d8e2ef" stroke-dasharray="4 5"/>`).join('')}<polygon points="0,145 ${xy.join(' ')} 600,145" fill="url(#wash)"/><polyline points="${xy.join(' ')}" fill="none" stroke="#335dda" stroke-width="3" vector-effect="non-scaling-stroke"/></svg><div class="axis"><span>${shortDate(day)}</span><span>${shortDate(plus(day,14))}</span><span>${shortDate(f.end)}</span></div>`;
}
function range(){const first=day.slice(0,7)+'-01';return [route.start||first,route.end||plus(month(first,1),-1)];}
function activity(){
 const [a,b]=range(),list=s.moves.filter(m=>!m.void&&m.date>=a&&m.date<=b);
 const sum=t=>list.filter(x=>x.type===t).reduce((v,x)=>v+BigInt(x.amount),0n);
 const inc=sum('In'),out=sum('Out'),by={};for(const x of list.filter(x=>x.type==='Out'))by[x.tag]=(by[x.tag]??0n)+BigInt(x.amount);
 return panel('Completed activity',`${fullDate(a)} – ${fullDate(b)}`,`<div class="stats">${[['Income',inc],['Spending',out],['Net movement',inc-out]].map(([t,n])=>`<div>${btn(t,'activity',t,'text')}<strong>${money(n)}</strong></div>`).join('')}</div>${Object.keys(by).length?'<details><summary>Spending by subcategory and concept</summary>'+Object.entries(by).map(([id,n])=>total(btn(esc(mtag(id).sub+' · '+tagName(id)),'activity',id,'text'),n)).join('')+'</details>':''}`,btn('Change period','period','','text'));
}
function home(){
 const tab=route.tab||'Summary',first=s.accounts.length?'':`<div class="onboard"><div><strong>Set your starting balance</strong><small>Add your first account or cash wallet to begin.</small></div>${btn('Add first account','editAccount','','secondary')}</div>`;
 const payments=(name,rows,k)=>panel(name,`${rows.length} outstanding${rows.length>3?' · 3 shown · '+(rows.length-3)+' more '+(k==='due'?'overdue':'upcoming'):''}`,rows.slice(0,3).map(orow).join('')||empty(k==='due'?'No overdue payments.':'No outgoing payments scheduled.'),btn('View all','queue',k,'text'));
 const missed=f.rows.filter(o=>o.type!=='Out'&&o.remaining>0n&&o.date<=day);
 return title('Financial overview','Your balances, payments and cash flow.',addMove)+tabs(['Summary','Upcoming Payments'],tab)+cards()+first+(tab==='Summary'?
 `<div class="grid"><div>${panel('Cash flow forecast',`${fullDate(day)} – ${fullDate(f.end)}`,curve()+`<div class="totalrow"><small>Lowest balance · ${shortDate(f.low.date)}</small><strong>${money(f.low.value)}</strong></div>`+(f.short?btn('First shortfall · '+shortDate(f.short.date)+' · '+money(-f.short.value),'point',f.short.date,'danger'):'<span class="pill good">No projected shortfall</span>'),btn('View forecast','forecast','','text'))}${activity()}</div><div>${payments('Upcoming payments',f.upcoming,'upcoming')}${panel('Monthly commitments','Active recurring payments',`<h2>${money(f.recurring)}</h2>`,btn('View','bills','','text'))}${f.due.length?payments('Due payments',f.due,'due'):''}</div></div>`:payments('Upcoming payments',f.upcoming,'upcoming')+payments('Due payments',f.due,'due')+panel('Confirm receipts and transfers','Due or missed confirmations',missed.map(orow).join('')||empty('No receipts or transfers awaiting review.')))+(tab==='Summary'&&missed.length?panel('Due for confirmation','Receipts and transfers',missed.map(orow).join('')):'');
}


function accountPage(id){
 if(!id)return title('Accounts & cash','Balances across your accounts and wallets.',btn('Add account','editAccount','','primary'))+panel('Owned funds','Balances as of '+fullDate(day),[...s.accounts,{id:'?',name:'Undefined',kind:'Unassigned money'}].map(a=>`<div class="row"><div class="grow"><strong>${esc(a.name)}</strong><small>${esc(a.kind)}${a.archived?' · Archived':''}</small></div><strong>${money(f.accounts[a.id])}</strong>${btn('Open','account',a.id,'text')}</div>`).join('')+total('Current Balance',f.current));
 const a=find('accounts',id);
 return title(esc(label(s,id)),'Account details',btn('Add movement','newMove',id,'primary'))+panel('Available balance',fullDate(day),total('Current funds',f.accounts[id])+`<div class="actions">${a?btn('Edit opening','editAccount',id)+btn('Verify balance','verify',id)+btn(a.archived?'Unarchive':'Archive','archiveAccount',id):''}</div>`)+panel('Movements','Confirmed activity',s.moves.filter(m=>!m.void&&(m.from===id||m.to===id)).sort(byDate).map(mrow).join('')||empty('No movements recorded.'))+panel('Account forecast','Daily closing funds',pointTable(id))+panel('Scheduled activity','Open items using this account',f.rows.filter(o=>o.remaining&&(o.from===id||o.to===id)).map(orow).join('')||empty('No pending commitments.'));
}
function pointTable(id){return `<div class="scroll"><table><thead><tr><th>Ledger date</th><th>End-of-day balance</th></tr></thead><tbody>${f.points.map(p=>`<tr><td>${btn(fullDate(p.date),'point',p.date,'text')}</td><td>${money(id?p.accounts[id]:p.value)}</td></tr>`).join('')}</tbody></table></div>`;}
const byDate=(a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id);
function ledgerPage(){
 const z=route.filters||{},matches=m=>{
 const c=mtag(m.tag);
 return (!m.void||z.state==='Voided')&&(!z.state||(z.state==='Voided'?m.void:z.state==='Linked'?s.links.some(a=>a.move===m.id):!s.links.some(a=>a.move===m.id)))&&(!z.type||z.type===m.type)&&(!z.from||m.date>=z.from)&&(!z.until||m.date<=z.until)&&(!z.account||m.from===z.account||m.to===z.account)&&(!z.major||c.major===z.major)&&(!z.sub||c.sub===z.sub)&&(!z.tag||z.tag===m.tag)&&(!z.excludeSelf||m.type!=='Self')&&(!z.q||[c.name,c.sub,m.notes,label(s,m.from),label(s,m.to)].join(' ').toLowerCase().includes(z.q.toLowerCase()));
 };
 filtered=s.moves.filter(matches).sort(byDate);
 return title('Movements','Confirmed transactions in your ledger.',addMove)+panel('Transaction history',`${filtered.length} matching movements`,`<div class="tools">${btn('Search & filters','filters')}${Object.values(z).some(Boolean)?btn('Clear filters','clear','','text'):''}${btn('Export filtered CSV','csv','filtered','text')}</div><div>${Object.entries(z).filter(([,v])=>v).map(([k,v])=>`<span class="pill">${esc(k)} · ${esc(k==='tag'?tagName(v):k==='account'?label(s,v):v)}</span> `).join('')}</div>`+(filtered.map(mrow).join('')||empty('No matching movements. Add a movement or change the filters.')));
}
const tabKind={'Obligations':'debt','Recurring Payments':'bill','Planned':'plan'};
function schedulePage(){
 const tab=route.tab||'Obligations',kind=tabKind[tab],list=s.schedules.filter(x=>x.kind===kind);
 return title('Obligations','Manage debt, recurring payments and one-time plans.',btn('Add '+({debt:'obligation',bill:'recurring payment',plan:'planned item'}[kind]),'schedule',kind,'primary'))+tabs(Object.keys(tabKind),tab)+panel(tab,kind==='debt'?'Outstanding balances and installment progress':kind==='bill'?'Monthly bills and subscriptions':'One-time expenses, income and transfers',list.map(p=>{
 const rows=f.rows.filter(o=>o.id===p.id),next=rows.find(o=>o.remaining>0n),t=p.terms.at(-1),owed=rows.reduce((v,o)=>v+o.remaining,0n);
 return `<div class="row"><div class="grow"><strong>${esc(tagName(t.tag))}</strong><small>${kind==='debt'?(p.before+rows.filter(o=>!o.remaining).length)+' of '+p.count+' installments paid':kind==='bill'?(t.pause?'Paused':'Monthly')+' · '+(t.autopay?'Autopay':'Manual'):'One-time '+p.type}${next?' · '+fullDate(next.date):''}</small></div><strong>${money(kind==='debt'?owed:kind==='bill'?t.amount:next?.remaining??0)}</strong>${btn('Details','series',p.id,'text')}</div>`;
 }).join('')||empty('No '+tab.toLowerCase()+' recorded.'));
}
function seriesPage(id){
 const p=find('schedules',id);if(!p)return empty('This schedule is no longer available.');
 const t=p.terms.at(-1),rows=f.rows.filter(o=>o.id===id),tot=rows.reduce((v,o)=>v+o.remaining,0n);
 return title(esc(tagName(t.tag)),esc(mtag(t.tag).major+' › '+mtag(t.tag).sub))+panel('Schedule details',esc(label(s,p.type==='In'?t.to:t.from)),(p.kind==='debt'?total('Original principal',p.principal)+total('Agreed repayment at setup',BigInt(p.originalAmount??p.terms[0].amount)*BigInt(p.count-1)+BigInt(p.originalFinal??p.final))+total('Remaining debt',tot)+`<p>${p.before+rows.filter(o=>!o.remaining).length} of ${p.count} installments paid · ${p.before} paid before setup</p><small>EA ${esc(p.ea||'—')} · EM ${esc(p.em||'—')}</small>`:'')+(p.kind==='bill'?total('Standard monthly amount',t.amount)+btn(t.pause?'Resume':'Pause','toggleSeries',p.id):''))+
 panel('Occurrences',p.kind==='bill'?'Recorded history and projected monthly occurrences':'All installments and planned dates',rows.map(orow).join('')||empty('No unpaid installments or scheduled occurrences.'));
}
function settings(){
 return title('Data & settings','Manage this local ledger and its backups.')+panel('Data & backup','Financial records stay in this browser profile.',`<p>Use a full backup to recover your ledger or move it to another device. Backups and CSV files contain readable financial data.</p><p class="notice">${record.backup?'Last verified export: '+esc(record.backup.date)+(record.backup.hashRev===record.rev?'':' · check for recent changes'):'No verified full backup yet.'}</p><div class="actions">${btn('Export full backup','export','','primary')}${btn('Restore backup','import')}${btn('Export all CSV','csv','all')}</div>`)+panel('Ledger settings','Local storage · IndexedDB',`<p>Currency <strong>COP</strong> · Time zone <strong>${esc(s.zone)}</strong></p><small>Keep using this regular browser profile. Clearing site data or using a temporary profile can remove your ledger.</small><div>${btn('Change time zone','zone','','text')}${btn('Storage status','storage','','text')}</div>`)+panel('Classifications and parties','Shared by entry forms, reports and filters',`${btn('Add classification','editTag')} ${btn('Add external party','editParty')}<details><summary>Classification catalog (${s.tags.length})</summary>${s.tags.map(c=>`<div class="row"><span><i class="catdot" style="--dot:${esc(c.color)}"></i>${esc(c.major+' › '+c.sub+' › '+c.name)}${c.archived?' · Archived':''}</span>${btn('Edit','editTag',c.id,'text')}</div>`).join('')}</details><details><summary>External parties (${s.parties.length})</summary>${s.parties.map(p=>`<div class="row">${esc(p.name)}${p.archived?' · Archived':''}${btn('Edit','editParty',p.id,'text')}</div>`).join('')}</details>`);
}
function render(){
 const page=route.page;$('crumb').textContent=page;$('topdate').innerHTML=icon('calendar')+' '+fullDate(day);
 $('nav').innerHTML=Object.entries(pages).map(([name,k])=>btn(icon(k)+esc(name),'go',name,name===page?'active':'')).join('');
 let html='';
 if(route.detail==='forecast')html=title('Balance forecast',fullDate(day)+' – '+fullDate(f.end))+panel('Balance breakdown','Each amount opens its contributing records.',total(btn('Current funds','accounts','','text'),f.current)+total(btn('Expected income','queue','income','text'),f.expected)+total(btn('Upcoming expenses','queue','window','text'),-f.expenses)+total(btn('Overdue expenses','queue','due','text'),-f.overdue)+total('Real Balance',f.real))+panel('Daily balances',f.short?'First shortfall on '+fullDate(f.short.date):'No projected shortfall',curve()+pointTable());
 else if(route.detail==='queue'){
 const list=route.id==='due'?f.due:route.id==='income'?f.rows.filter(o=>o.remaining&&o.type==='In'&&o.date>=day&&o.date<=f.end):route.id==='window'?f.upcoming.filter(o=>o.date<=f.end):f.upcoming;
 html=title(({due:'Overdue payments',income:'Expected income',window:'Upcoming expenses',upcoming:'Upcoming payments'})[route.id])+panel('Payment list','',list.map(orow).join('')||empty('No matching items.'));
 }else if(route.detail==='series')html=seriesPage(route.id);
 else if(page==='Home')html=home();
 else if(page==='Movements')html=ledgerPage();
 else if(page==='Accounts & Cash')html=accountPage(route.id);
 else if(page==='Obligations')html=schedulePage();
 else html=settings();
 $('main').innerHTML=(trail.length?btn('‹ Back','back','','back text'):'')+html;
}
const acOptions=(selected,undef=true)=>[...(undef?[['?','Undefined · unassigned']]:[]),...s.accounts.filter(a=>!a.archived||a.id===selected).map(a=>[a.id,a.name])];
const parties=(selected)=>[['','Unspecified'],...s.parties.filter(x=>!x.archived||x.id===selected).map(x=>[x.id,x.name]),['+','Add new external party…']];
function endpoints(type,from,to){
 const fromOpts=type==='In'?parties(from):acOptions(from,type!=='Self'),toOpts=type==='Out'?parties(to):acOptions(to,type!=='Self');
 return pair(select('Money From','from',fromOpts,from),select('Money To','to',toOpts,to))+'<div id="partyinline"></div>';
}
function tagField(major,id){
 return select('Classification · subcategory / concept','tag',[...s.tags.filter(x=>(major?x.major===major:true)&&(!x.archived||x.id===id)).map(x=>[x.id,x.sub+' / '+x.name]),['+','Create classification…']],id)+'<div id="taginline"></div>';
}
function inlineUI(){
 const el=form.elements;
 if($('taginline')&&el.tag){if(el.tag.value==='+'&&!el.newSub)$('taginline').innerHTML=pair(field('New subcategory','newSub','','text','required list="subchoices"')+`<datalist id="subchoices">${[...new Set(s.tags.map(x=>x.sub))].map(x=>opt(x,x)).join('')}</datalist>`,field('New concept','newConcept','','text','required'));else if(el.tag.value!=='+')$('taginline').innerHTML='';}
 if($('partyinline')){const add=el.from?.value==='+'||el.to?.value==='+';if(add&&!el.newParty)$('partyinline').innerHTML=field('New external party','newParty','','text','required');if(!add)$('partyinline').innerHTML='';}
}
function resolveFields(data,d,major){
 if(d.tag==='+'){const c={id:uid(),major,sub:d.newSub.trim(),name:d.newConcept.trim(),color:'#1d4ed8',archived:false};data.tags.push(c);d.tag=c.id;}
 if(d.from==='+'||d.to==='+'){const p={id:uid(),name:d.newParty.trim(),archived:false};data.parties.push(p);if(d.from==='+')d.from=p.id;else d.to=p.id;}
 return {tag:d.tag,from:d.from,to:d.to,notes:d.notes||''};
}
const notes=v=>`<label>Notes <textarea name="notes">${esc(v)}</textarea></label>`;
const amt=(title,k,v='')=>field(title,k,v,'text','inputmode="decimal" required placeholder="0,00"');
const dateField=(t,k,v)=>field(t,k,v,'date','required');
function changeInline(e){if(['from','to','tag'].includes(e.target.name))inlineUI();}
function done(msg,extra=''){closeForm(true);toast(msg,extra+(lastUndo?.rev===record.rev?btn('Undo','undo','','text'):''));}
function updated(old,n,msg){if(old!==n)check(confirm(msg),'No changes were saved.');}


function accountForm(id){
 const a=find('accounts',id),opening=a?inputMoney(a.opening):'';
 openForm(a?'Edit account':'Add account or cash wallet',field('Name','name',a?.name,'text','required maxlength="100"')+select('Type','kind',choices(['Account','Cash']),a?.kind)+pair(amt('Opening balance · COP','opening',opening),dateField('Opening date','date',a?.date||day))+note('The opening balance is the money held immediately before the first transaction on that date.'),async d=>{
  const v={name:d.name.trim(),kind:d.kind,opening:amount(d.opening,true),date:d.date};check(v.date<=day,'Choose an opening date through today.');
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
   const n=amount(d.amount);if(o)check(d.date<=day,'Use today or an earlier actual date.');
   const future=d.date>day,existingLinks=old?s.links.filter(x=>x.move===id):[];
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
      l.amount=String(l.full?BigInt(n):BigInt(n)>capacity?capacity:BigInt(n));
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
function scheduleForm(kind){
 const major=kind==='plan'?'Planned':kind==='bill'?'Recurring Payments':'Obligations';
 openForm('Add '+({bill:'recurring payment',debt:'obligation',plan:'planned item'}[kind]),(kind==='plan'?select('Direction','type',choices(['Out','In','Self']),'Out'):'')+
 tagField(major)+amt(kind==='debt'?'Regular installment · COP':'Expected amount · COP','amount')+dateField(kind==='debt'?'Next unpaid date':'Due date','date',day)+
 (kind==='debt'?amt('Original principal · COP','principal')+pair(field('Total installments','count','1','number','required min="1" max="12000"'),field('Already fully paid','before','0','number','min="0" required'))+field('Different final installment · COP (optional)','final')+pair(field('Effective annual rate % (optional)','ea','','number','min="0" step="any"'),field('Effective monthly rate % (optional)','em','','number','min="0" step="any"')):'')+
 `<div id="endpoints">${endpoints('Out',s.accounts.find(a=>!a.archived)?.id||'?','')}</div>`+(kind!=='plan'?checkbox('Autopay arrangement','autopay',false):'')+notes(''),async d=>{
  const n=amount(d.amount),count=kind==='debt'?Number(d.count):1,before=kind==='debt'?Number(d.before):0,final=d.final?amount(d.final):n;
  if(kind==='debt'){check(before<=count,'Already paid cannot exceed the installment count.');check(confirm('Principal: '+money(amount(d.principal))+'\nAgreed payable total: '+money(BigInt(n)*BigInt(count-1)+BigInt(final))+'\nNo cash movement will be recorded. Save this schedule?'),'Review the debt terms.');}
  await save(data=>{const info=resolveFields(data,d,major);data.schedules.push({id:uid(),kind,type:d.type||'Out',count,before,terms:[{start:before,date:d.date||day,effective:day,amount:n,autopay:!!d.autopay,...info}],...(kind==='debt'?{principal:amount(d.principal),final,originalAmount:n,originalFinal:final,ea:d.ea,em:d.em}:{})});});done('Schedule saved.');
 },'Save schedule',e=>{
  if(e.type==='input'&&e.target.name==='type')$('endpoints').innerHTML=endpoints(form.elements.type.value);
  if(kind==='debt'&&['before','count'].includes(e.target.name)){const paid=form.elements.before.value===form.elements.count.value;form.elements.date.required=!paid;form.elements.date.disabled=paid;}
  changeInline(e);
 });
}
function occurrence(key){
 const o=slotByKey(s,key);if(!o)return;const links=s.links.filter(l=>l.key===key);
 openForm(escPlain(tagName(o.tag)),`<p>${fullDate(o.date)} · ${o.type} · ${esc(status(o,day))}</p>`+total('Expected amount',o.amount)+total('Applied payments',o.paid)+total('Unpaid remainder',o.remaining)+`<p>${esc(label(s,o.from))} → ${esc(label(s,o.to))}</p><small>${esc(o.notes||'')}</small><div class="tools">${o.remaining>0n?btn(o.type==='Out'?'Record payment':o.type==='In'?'Record receipt':'Record transfer','pay',key,'primary')+btn('Link existing movement','link',key)+btn('Edit occurrence','editOcc',key)+btn('Not yet','dismiss'):''}${o.remaining&&o.kind==='plan'?btn('Cancel unpaid remainder','cancelOcc',key,'danger'):''}${btn('Open schedule','series',o.id,'text')}</div>`+links.map(l=>mrow(find('moves',l.move))).join(''),null);
}
function escPlain(t){return String(t);}
function moveDetail(id){
 const m=find('moves',id);if(!m)return;const c=mtag(m.tag),links=s.links.filter(l=>l.move===id);
 openForm(tagName(m.tag),total(m.type,m.amount)+`<p>${fullDate(m.date)} · ${m.void?'Voided':'Confirmed'}</p><p>${esc(label(s,m.from))} → ${esc(label(s,m.to))}</p><p>${esc(c.major+' › '+c.sub+' › '+c.name)}</p><small>${esc(m.notes)}</small>`+
 (links.length?total('Unapplied on this movement',BigInt(m.amount)-links.reduce((v,l)=>v+BigInt(l.amount),0n))+links.map(l=>`<div class="row">${btn('Open occurrence · '+money(l.amount),'occ',l.key,'text')}${btn('Unlink and keep cash','unlink',l.id,'text')}</div>`).join(''):'')+
 `<div class="tools">${!m.void?btn('Edit','editMove',id)+btn(m.origin==='payment'?'Reverse payment':'Void movement','voidMove',id,'danger'):btn('Restore cash movement','unvoid',id)}</div>`,null);
}
function editOcc(key){
 const o=slotByKey(s,key),p=find('schedules',o.id);
 openForm('Edit '+(o.kind==='debt'?'installment terms':'scheduled item'),(o.kind==='bill'?select('Apply changes to','scope',choices(['This occurrence only','This and future occurrences'])):'')+pair(amt('Expected amount · COP','amount',inputMoney(o.amount)),dateField('Due date','date',o.date))+tagField(mtag(o.tag).major,o.tag)+`<div id="endpoints">${endpoints(o.type,o.from,o.to)}</div>`+(o.kind!=='plan'?checkbox('Autopay arrangement','autopay',o.autopay):'')+notes(o.notes),async d=>{
  const n=amount(d.amount);check(BigInt(n)>=o.paid,'The amount must cover payments already applied.');
  const future=d.scope==='This and future occurrences';
  check(confirm('Apply '+money(n)+' due '+fullDate(d.date)+(future?' to the series starting at this occurrence?':' to this occurrence?')),'Review your changes.');
  await save(data=>{
   const changes={...resolveFields(data,d,mtag(o.tag).major),date:d.date,amount:n,autopay:!!d.autopay};
   if(future){const series=data.schedules.find(x=>x.id===p.id);check(!series.terms.some(t=>t.start>o.n),'A later term revision exists. Edit that segment separately.');
     for(const row of f.rows.filter(r=>r.id===p.id&&r.n>=o.n&&(r.paid>0n||r.canceled))){override(data,row.key,{amount:row.amount,date:row.date,from:row.from,to:row.to,tag:row.tag,autopay:!!row.autopay,notes:row.notes||''});}
     const old=series.terms.at(-1);series.terms=series.terms.filter(t=>t.start<o.n);series.terms.push({...old,start:o.n,effective:d.date,...changes});
   }else override(data,key,changes);
  });done('Schedule updated.');
 },'Save changes',changeInline);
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
 select('Major category','major',all.concat(choices(majors)),z.major)+select('Subcategory','sub',all.concat(choices([...new Set(s.tags.map(x=>x.sub))])),z.sub)+select('Concept','tag',all.concat(s.tags.map(x=>[x.id,x.major+' / '+x.name])),z.tag)+select('Payment status','state',all.concat(choices(['Linked','Unlinked','Voided'])),z.state),async d=>{
 check(!d.from||!d.until||d.from<=d.until,'Start date must precede end date.');closeForm(true);route.filters=d;render();
 },'Apply filters');
}
function catalog(id,party){
 const a=find(party?'parties':'tags',id);
 openForm((a?'Edit ':'Add ')+(party?'external party':'classification'),(party?'':(a?note(esc(a.major)):select('Major category','major',choices(majors)))+field('Subcategory','sub',a?.sub,'text','required')+field('Tag color','color',a?.color||'#1d4ed8','color'))+field('Name','name',a?.name,'text','required')+checkbox('Archived · retain history','archived',a?.archived),async d=>{
  await save(data=>{const list=party?data.parties:data.tags;const v={name:d.name.trim(),archived:!!d.archived,...(party?{}:{major:a?.major??d.major,sub:d.sub.trim(),color:d.color})};if(a)Object.assign(list.find(x=>x.id===id),v);else list.push({id:uid(),...v});});done('Directory updated.');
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
  if(!preview){preview=await parseBackup(form.elements.file.files[0]);const c=preview.controls;
   $('restorepreview').innerHTML=note('Exported '+esc(preview.exportedAt)+' · comparison date '+fullDate(preview.comparisonDate))+`<p>Replace ledger ${esc(s.id)} (${s.accounts.length} accounts, ${s.moves.length} movements) with ${esc(preview.ledger.id)}.</p><p>${preview.counts.accounts} accounts · ${preview.counts.moves} movements · ${preview.counts.links} allocations</p>`+total('Current Balance',c.current)+total('Real Balance',c.real)+total('Obligations',c.debt)+total('Undefined',c.undefined)+btn('Export current ledger first','export','','text');
   $('actions').querySelector('[type=submit]').textContent='Replace this ledger';return;
  }
  check(confirm('Replace the current Wallapp ledger with this verified backup?'),'Restore canceled. Your ledger is unchanged.');
  await save((_,w)=>{w.data=preview.ledger;w.backup=null;});trail=[];route={page:'Home'};render();done('Backup restored.');
 },'Inspect backup',e=>{if(e.target.name==='file'){preview=null;$('restorepreview').innerHTML='';$('actions').querySelector('[type=submit]').textContent='Inspect backup';}});
}
function pauseResume(id){
 const p=find('schedules',id),t=p.terms.at(-1),resume=!!t.pause;
 openForm(resume?'Resume monthly payments':'Pause monthly payments',dateField(resume?'Next due date':'Pause from','date',day)+note('Completed, partial, due and overdue items are preserved.'),async d=>{
  check(d.date>=day,'Choose today or a future date.');
  await save(data=>{
    const p=data.schedules.find(x=>x.id===id),t=p.terms.at(-1);
    if(resume){
     check(d.date>=t.pause,'The next date must follow the pause.');
     let start=t.stop;const next={...t,start,date:d.date,effective:d.date};delete next.pause;delete next.stop;
     if(start===t.start)p.terms.pop();p.terms.push(next);
    }else{
     const existing=f.rows.filter(x=>x.id===id&&x.n>=t.start&&(x.date<=day||x.paid>0n));
     const boundary=existing.reduce((v,o)=>Math.max(v,o.n+1),t.start);
     let stop=t.start;while(month(t.date,stop-t.start)<d.date)stop++;
     t.stop=Math.max(stop,boundary);t.pause=d.date;
     check(!data.overrides.some(o=>o.key.startsWith(id+'/')&&Number(o.key.split('/')[1])>=t.stop),'Future occurrence overrides exist. Review those items before pausing.');
    }
  });done('Monthly schedule updated.');
 });
}
async function dispatch(a,id){
 switch(a){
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
 case 'queue':navigate({page:'Home',detail:'queue',id});break;
 case 'series':if(dialog.open)closeForm(true);navigate({page:'Obligations',detail:'series',id});break;
 case 'point':{
 const p=f.points.find(p=>p.date===id);
 openForm(fullDate(id),total('End-of-day balance',p.value)+p.items.map(orow).join('')+(p.items.length?'':empty('No scheduled changes on this day.'))+Object.entries(p.accounts).map(([k,v])=>total(btn(esc(label(s,k)),'openAccount',k,'text'),v)).join(''),null);break;
 }
 case 'openAccount':closeForm(true);navigate({page:'Accounts & Cash',id});break;
 case 'period':{const [a,b]=range();openForm('Reporting period',pair(dateField('From','from',a),dateField('Through','until',b)),async d=>{check(d.from<=d.until,'Check the date range.');route.start=d.from;route.end=d.until;closeForm(true);render();},'Apply');break;}
 case 'activity':{const [from,until]=range();const z={from,until};if(id==='Income'||id==='Spending')z.type=id==='Income'?'In':'Out';else if(id==='Net movement')z.excludeSelf=true;else z.tag=id;navigate({page:'Movements',filters:z});break;}
 case 'newMove':movementForm('',id);break;
 case 'editMove':movementForm(id);break;
 case 'movement':moveDetail(id);break;
 case 'editAccount':accountForm(id);break;
 case 'schedule':scheduleForm(id);break;
 case 'toggleSeries':pauseResume(id);break;
 case 'occ':occurrence(id);break;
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
 case 'verify':{const ac=find('accounts',id);openForm('Verify '+ac.name,dateField('As-of date','date',day)+amt('Counted or bank balance · COP','amount')+'<div id="comparison"></div>',async d=>{
  check(d.date>=ac.date&&d.date<=day,'Choose a date from the opening date through today.');const b=balance(s,id,d.date),delta=BigInt(amount(d.amount,true))-b;
  $('comparison').innerHTML=total('Calculated balance',b)+note(delta===0n?'Amounts match.':'Counted amount is '+money(delta<0n?-delta:delta)+(delta<0n?' below':' above')+' Wallapp.')+s.moves.filter(m=>!m.void&&m.date<=d.date&&(m.from===id||m.to===id)).map(mrow).join('');dirty=false;
 },'Compare');break;}
 case 'filters':filterForm();break;
 case 'clear':route.filters={};render();break;
 case 'editTag':catalog(id,false);break;
 case 'editParty':catalog(id,true);break;
 case 'zone':openForm('Ledger time zone',field('IANA time zone','zone',s.zone,'text','required'),async d=>{const next=today(d.zone);check(confirm('Ledger date: '+day+' → '+next+'\nNew forecast ends '+plus(next,29)+'. Due classifications will follow this date.'),'Time zone unchanged.');await save(data=>data.zone=d.zone);done('Time zone saved.');});break;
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
async function init(){
 try{setState(await openStore());render();
 if('BroadcastChannel' in window){channel=new BroadcastChannel('wallapp-updates');channel.onmessage=async()=>{await refresh();if(dialog.open&&editing)$('error').textContent='The ledger changed. Reopen this draft to review the latest values.';};}
 window.addEventListener('focus',()=>refresh().catch(e=>toast(e.message)));
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh().catch(e=>toast(e.message));});
 setInterval(()=>{if(today(s.zone)!==day)refresh().catch(e=>toast(e.message));},1000);
 }catch(e){$('main').innerHTML=panel('Local ledger could not open','',note(esc(e.message))+'<p>Use a regular Edge or Chrome profile and the supplied Start Wallapp launcher. Check available storage and reopen.</p>');}
}
init();

