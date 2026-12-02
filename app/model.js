import {loanBook,validateContract} from './loans.js';
import {upgradeLedger} from './management.js';
/* Money is stored as decimal strings of centavos. Derived arithmetic uses BigInt. */
export const majors = ['General','Recurring Payments','Obligations','Planned'];
export const uid = () => crypto.randomUUID();
export function check(condition, message) { if (!condition) throw Error(message); }
export function today(zone='America/Bogota', instant=new Date()) {
  const p = new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(instant);
  const part=k=>p.find(x=>x.type===k).value;
  return [part('year'),part('month'),part('day')].join('-');
}
export function dateOK(s) {
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d=new Date(s+'T12:00:00Z');
  return Number.isFinite(+d)&&d.toISOString().slice(0,10)===s;
}
export function plus(s,days) {
  const d=new Date(s+'T12:00:00Z'); d.setUTCDate(d.getUTCDate()+days); return d.toISOString().slice(0,10);
}
export function month(s,n) {
  const d=new Date(s+'T12:00:00Z'), anchor=d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth()+n+1,0); d.setUTCDate(Math.min(d.getUTCDate(),anchor));
  return d.toISOString().slice(0,10);
}
export function amount(raw,signed=false) {
  let s=String(raw).trim();
  check((signed||!s.startsWith('-'))&&/^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(s),'Use Colombian amounts, for example 19.000,50.');
  let [whole,frac='']=s.replaceAll('.','').replace('-','').split(',');
  let n=BigInt(whole)*100n+BigInt(frac.padEnd(2,'0')); if(s.startsWith('-')) n=-n;
  check(signed||n>0n,'Enter an amount greater than zero.'); return String(n);
}
export function numberText(value,group=true) {
  let n=BigInt(value), a=n<0n?-n:n;
  return (n<0n?'−':'')+(a/100n).toLocaleString('es-CO',{useGrouping:group})+(a%100n?','+String(a%100n).padStart(2,'0'):'');
}
export const inputMoney=n=>numberText(n,false).replace('−','-');
export const money=n=>'COP '+numberText(n);
export function blank() {
  const s={schema:1,id:uid(),zone:'America/Bogota',currency:'COP',scale:2,accounts:[],parties:[],tags:[],schedules:[],overrides:[],moves:[],links:[]};
  const seeds=[
    ['General','Income','Salary|Daily earnings|Tips|Repayments received'],['General','Everyday','Fuel|Groceries|Entertainment|Utilities|Other'],['General','Transfers','Own-account transfer'],
    ['Recurring Payments','Subscriptions','Spotify|Gym membership'],['Recurring Payments','Bills','Utilities'],
    ['Obligations','Debt','Loan|Installment purchase'],['Planned','Expected','Planned expense|Expected income|Own-account transfer']
  ];
  for(const [major,sub,names] of seeds) for(const name of names.split('|')) s.tags.push({id:uid(),major,sub,name,color:'#1d4ed8',archived:false});
  return upgradeLedger(s);
}
export const label=(s,id)=>s.accounts.find(x=>x.id===id)?.name??s.parties.find(x=>x.id===id)?.name??(id==='?'?'Undefined':'Unspecified');
export const tag=(s,id)=>s.tags.find(x=>x.id===id);
export const occKey=(id,n)=>id+'/'+n;
export function scheduleSlot(s,id,n) {
  const p=s.schedules.find(x=>x.id===id);
  if(p?.contracts)return loanBook(s,p).rows.find(row=>row.n===n)??null;
  if(!p||!Number.isSafeInteger(n)||n<0||n>=p.count&&p.kind!=='bill'||(p.kind==='debt'&&n<p.before)) return null;
  const segment=p.terms.filter(t=>t.start<=n).at(-1);
  if(!segment||segment.stop!=null&&n>=segment.stop) return null;
  const key=occKey(id,n), custom=s.overrides.find(x=>x.key===key);
  const row={...p,...segment,key,n,date:month(segment.date,n-segment.start),amount:p.kind==='debt'&&n===p.count-1?p.final:segment.amount,...custom};
  const allocations=s.links.filter(a=>a.key===key), paid=allocations.reduce((v,a)=>v+BigInt(a.amount),0n);
  const settlement=allocations.find(a=>a.full);
  const effective=settlement?BigInt(settlement.settledAmount??paid):BigInt(row.amount);
  const remaining=row.canceled?0n:effective-paid;
  return {...row,paid,remaining};
}
function distance(a,b){return (Number(b.slice(0,4))-Number(a.slice(0,4)))*12+Number(b.slice(5,7))-Number(a.slice(5,7));}
export function occurrences(s,day) {
  const rows=[];
  for(const p of s.schedules) {
    if(p.contracts){rows.push(...loanBook(s,p,day).rows);continue;}
    if(p.kind!=='bill') { for(let n=p.before??0;n<p.count;n++){const o=scheduleSlot(s,p.id,n);if(o) rows.push(o);} continue; }
    // For each segment include all due slots, overrides and allocations, then at least three further unpaid slots.
    const touched=[...s.overrides,...s.links].filter(x=>x.key.startsWith(p.id+'/')).map(x=>Number(x.key.split('/')[1]));
    for(const [i,t] of p.terms.entries()){
      const stop=Math.min(t.stop??Infinity,p.terms[i+1]?.start??Infinity);
      const horizon=t.start+Math.max(0,distance(t.date,plus(day,29)))+1;
      const last=touched.reduce((v,n)=>Math.max(v,n),horizon);
      for(let n=t.start,upcoming=0;n<stop&&(n<=last||upcoming<3);n++){
        const o=scheduleSlot(s,p.id,n); if(!o)continue;
        rows.push(o); if(n>=horizon&&o.date>=day&&o.remaining>0n)upcoming++;
      }
    }
  }
  return rows.sort((a,b)=>a.date.localeCompare(b.date)||a.key.localeCompare(b.key));
}
export function effect(row,id) {
  if(row.cashEffect==='opening')return 0n;
  return (row.to===id?BigInt(row.amount):0n)-(row.from===id?BigInt(row.amount):0n);
}
export function balance(s,id,day) {
  const a=s.accounts.find(x=>x.id===id);
  const opening=a&&a.date<=day?BigInt(a.opening):0n;
  return s.moves.filter(x=>!x.void&&x.date<=day).reduce((v,m)=>v+effect(m,id),opening);
}
export function summary(s,day=today(s.zone)){
  const accounts=Object.fromEntries([...s.accounts.map(x=>x.id),'?'].map(id=>[id,balance(s,id,day)]));
  const total=a=>Object.values(a).reduce((v,n)=>v+n,0n);
  const current=total(accounts),rows=occurrences(s,day),end=plus(day,29);
  const pending=rows.filter(o=>o.remaining>0n);
  const computed=s.schedules.filter(p=>p.contracts), computedIds=new Set(computed.map(p=>p.id));
  const debt=pending.filter(o=>o.kind==='debt'&&!computedIds.has(o.id)).reduce((v,o)=>v+o.remaining,0n)+computed.reduce((v,p)=>v+loanBook(s,p,day).outstanding,0n);
  const sum=list=>list.reduce((v,o)=>v+o.remaining,0n);
  const due=pending.filter(x=>x.type==='Out'&&x.date<day).sort((a,b)=>b.date.localeCompare(a.date)||a.key.localeCompare(b.key));
  const upcoming=pending.filter(x=>x.type==='Out'&&x.date>=day);
  const points=[], running={...accounts};
  for(let i=0;i<30;i++){
    const d=plus(day,i),items=pending.filter(o=>o.date===d||(i===0&&o.type==='Out'&&o.date<day));
    for(const o of items){if(o.type!=='In')running[o.from]-=o.remaining;if(o.type!=='Out')running[o.to]+=o.remaining;}
    points.push({date:d,value:total(running),accounts:{...running},items});
  }
  const recurring=s.schedules.filter(x=>x.kind==='bill').reduce((v,p)=>{
    const active=p.terms.filter(t=>(t.effective??t.date)<=day).at(-1);
    return v+(active&&(!active.pause||day<active.pause)?BigInt(active.amount):0n);
  },0n);
  return {day,end,accounts,current,rows,debt,due,upcoming,recurring,points,real:points.at(-1).value,
    low:points.reduce((a,b)=>a.value<=b.value?a:b),short:points.find(p=>p.value<0n),overdue:sum(due),
    expected:sum(pending.filter(o=>o.type==='In'&&o.date>=day&&o.date<=end)),expenses:sum(upcoming.filter(o=>o.date<=end))};
}
export function status(o,day){if(o.canceled)return 'Canceled';if(o.remaining===0n)return o.type==='In'?'Received':o.type==='Self'?'Transferred':'Paid';return (o.paid?'Partial · ':'')+(o.date<day?'Overdue':o.date===day?'Due today':'Upcoming');}
export function slotByKey(s,key){const [id,k]=String(key).split('/');return scheduleSlot(s,id,Number(k));}
export function override(s,key,changes){let o=s.overrides.find(x=>x.key===key);if(!o){o={key};s.overrides.push(o);}Object.assign(o,changes);}
export function allocate(s,m,o,applied,full=false){
  const a=BigInt(applied),used=s.links.filter(x=>x.move===m.id).reduce((v,x)=>v+BigInt(x.amount),0n);
  check(!m.void&&o.remaining>0n&&a>0n&&m.type===o.type,'Select a compatible open payment.');
  check(m.type!=='Self'||m.from===o.from&&m.to===o.to,'The transfer accounts must match.');
  check(used+a<=BigInt(m.amount),'The allocation exceeds the available movement amount.');
  check(o.kind!=='debt'||a<=o.remaining,'Allocate only the outstanding installment amount.');
  check(full||a<=o.remaining,'The partial amount exceeds the unpaid remainder.');
  s.links.push({id:uid(),move:m.id,key:o.key,amount:String(a),full:full&&o.kind!=='debt',...(full&&o.kind!=='debt'?{settledAmount:String(o.paid+a)}:{})});
}
export function validate(s) {
  check([1,2].includes(s?.schema)&&s.currency==='COP'&&s.scale===2,'Unsupported ledger format or currency.');
  today(s.zone);const ids=new Set();
  const ident=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(x);
  const integer=v=>typeof v==='string'&&/^-?(0|[1-9]\d*)$/.test(v);
  const positive=v=>integer(v)&&BigInt(v)>0n;
  const name=v=>typeof v==='string'&&v.trim().length>0;
  check(ident(s.id)&&typeof s.zone==='string','Invalid ledger identity or zone.');
  for(const table of ['accounts','parties','tags','schedules','moves','links']){
    check(Array.isArray(s[table]),'Missing records: '+table);
    for(const x of s[table]){check(ident(x.id)&&!ids.has(x.id),'Invalid or duplicate record ID.');ids.add(x.id);}
  }
  const ac=id=>s.accounts.some(x=>x.id===id), ext=id=>id===''||s.parties.some(x=>x.id===id);
  function endpoints(x){
    check(x.type==='In'?ext(x.from)&&(ac(x.to)||x.to==='?'):x.type==='Out'?(ac(x.from)||x.from==='?')&&ext(x.to):x.type==='Self'&&ac(x.from)&&ac(x.to)&&x.from!==x.to,'Money From and Money To must match the direction.');
    check(!!tag(s,x.tag),'Choose a classification.');
  }
  for(const x of s.accounts)check(name(x.name)&&['Account','Cash'].includes(x.kind)&&integer(x.opening)&&dateOK(x.date),'Invalid account name, opening balance or date.');
  for(const x of s.parties)check(name(x.name),'Enter a party name.');
  for(const x of s.tags)check(name(x.sub)&&name(x.name)&&majors.includes(x.major)&&/^#[a-fA-F0-9]{6}$/.test(x.color),'Invalid classification.');
  for(const p of s.schedules){
    check(['bill','debt','plan'].includes(p.kind)&&Array.isArray(p.terms)&&p.terms.length&&Number.isSafeInteger(p.before)&&p.before>=0,'Invalid schedule.');
    check(p.kind==='bill'||Number.isSafeInteger(p.count)&&p.count>=1&&p.count<=12000&&p.before<=p.count,'Invalid installment count (1–12,000).');
    check(p.kind!=='plan'||p.count===1&&p.before===0,'Invalid one-time plan.');
    check(p.kind!=='debt'||positive(p.principal)&&positive(p.final),'Invalid contractual amount.');
    if(p.contracts){
      check(p.kind==='debt'&&p.before===0&&p.contracts.length>0,'Invalid loan contract.');
      let last=-1;
      for(const c of p.contracts){validateContract(c);check(c.mode===p.contracts[0].mode&&c.start>last,'Invalid contract order.');last=c.start;}
      check(p.contracts[0].start===0,'Loan must start at installment one.');
      loanBook(s,p);
    }
    let prior=-1;
    for(const t of p.terms){
      check(Number.isSafeInteger(t.start)&&t.start>=0&&t.start>prior&&dateOK(t.date)&&positive(t.amount),'Invalid schedule terms.');
      check(t.stop==null||Number.isSafeInteger(t.stop)&&t.stop>=t.start,'Invalid pause boundary.');
      check((!t.pause||dateOK(t.pause))&&(!t.effective||dateOK(t.effective)),'Invalid effective date.');
      endpoints({...p,...t});check(p.kind==='plan'||p.type==='Out','Bills and debts must be outgoing.');
      prior=t.start;
    }
    check(p.terms[0].start===p.before,'Invalid first installment.');
  }
  check(Array.isArray(s.overrides),'Missing overrides.');
  const seen=new Set();
  for(const o of s.overrides){
    check(Object.keys(o).every(k=>['key','date','amount','from','to','tag','notes','canceled','autopay'].includes(k)),'Invalid occurrence fields.');
    const row=slotByKey(s,o.key);check(row&&row.key===o.key&&!seen.has(o.key)&&positive(row.amount)&&dateOK(row.date),'Invalid or duplicate occurrence override.');seen.add(o.key);endpoints(row);
  }
  for(const m of s.moves){
    check(!m.unknownDate||m.date==="2000-01-01","Unknown-date history must use the placeholder date.");
    endpoints(m);check(positive(m.amount)&&dateOK(m.date),'Invalid actual amount or date.');
    for(const a of s.accounts.filter(a=>a.id===m.from||a.id===m.to))check(m.void||m.cashEffect==='opening'||a.date<=m.date,'The actual date precedes the account opening. Correct the opening date in Accounts & Cash.');
  }
  const paid=new Map(), closed=new Set();
  for(const l of s.links){
    const m=s.moves.find(x=>x.id===l.move),p=s.schedules.find(x=>x.id===l.key.split('/')[0]);
    if(p?.contracts){
      check(m&&!m.void&&m.type==='Out'&&positive(l.amount)&&(!l.kind||['term','payment','payoff'].includes(l.kind)),'Invalid loan allocation.');
      check(!l.kind||/^\d+$/.test(l.key.split('/')[1]),'Invalid loan payment anchor.');
      if(l.kind==='payoff')check(integer(l.cost)&&BigInt(l.cost)>=0n&&BigInt(l.cost)<=BigInt(l.amount),'Invalid payoff cost.');
      paid.set(m.id,(paid.get(m.id)??0n)+BigInt(l.amount));check(paid.get(m.id)<=BigInt(m.amount),'Allocations exceed movement amount.');continue;
    }
    const o=slotByKey(s,l.key);
    check(m&&!m.void&&o&&o.key===l.key&&positive(l.amount)&&m.type===o.type,'Invalid payment link.');
    check(m.type!=='Self'||m.from===o.from&&m.to===o.to,'Incompatible transfer link.');
    check(!(l.full&&o.kind==='debt')&&(!l.full||!closed.has(l.key))&&o.remaining>=0n,'Conflicting settlement.');
    if(l.full)closed.add(l.key);
    paid.set(m.id,(paid.get(m.id)??0n)+BigInt(l.amount));
    check(paid.get(m.id)<=BigInt(m.amount),'Allocations exceed the movement amount.');
    check(o.kind!=='debt'&&s.links.some(x=>x.key===l.key&&x.full)||o.paid<=BigInt(o.amount),'Allocations exceed the occurrence amount.');
  }
  if(s.schema===2){
    check(Array.isArray(s.bin)&&Array.isArray(s.subcategories),'Missing catalog or recovery bin.');
    const catalog=new Map(s.subcategories.map(x=>[x.id,x]));check(catalog.size===s.subcategories.length,'Duplicate subcategory identity.');
    for(const sub of s.subcategories)check(ident(sub.id)&&majors.includes(sub.major)&&name(sub.name),'Invalid subcategory.');
    for(const t of s.tags){const sub=catalog.get(t.subId);check(sub&&sub.name===t.sub&&sub.major===t.major,'Broken subcategory reference.');}
  }
  return s;
}
