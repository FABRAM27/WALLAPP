import {dateOK, plus, month, elapsedDays, readWindow, windowEnd, defaultWindow, defaultForecast, dayConventions, recurringDate, firstRecurringIndex} from './calendar.js';
import {occupationCalendarRows} from './occupations.js';
export {dateOK, plus, month} from './calendar.js';
import {loanBook,validateContract} from './loans.js';
import {currentSchema, upgradeCurrent, validateCurrent} from './schema.js';
/* Money is stored as decimal strings of centavos. Derived arithmetic uses BigInt. */
export const majors = ['General','Recurring Payments','Obligations','Planned'];
export const uid = () => crypto.randomUUID();
export function check(condition, message) { if (!condition) throw Error(message); }
export function today(zone='America/Bogota', instant=new Date()) {
  const p = new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(instant);
  const part=k=>p.find(x=>x.type===k).value;
  return [part('year'),part('month'),part('day')].join('-');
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
  return upgradeCurrent(s);
}
export const label=(s,id)=>s.accounts.find(x=>x.id===id)?.name??s.parties.find(x=>x.id===id)?.name??(id==='?'?'Undefined':'Unspecified');
export const tag=(s,id)=>s.tags.find(x=>x.id===id);
export const occKey=(id,n)=>id+'/'+n;
function occurrenceIndex(s, asOf) {
  const series = new Map();
  const actualDate = asOf ? new Map(s.moves.map(move => [move.id, move.date])) : null;
  const dataFor = key => {
    const [id, position] = key.split('/');
    const n = Number(position);
    if (occKey(id, n) !== key || !Number.isSafeInteger(n) || n < 0) return null;
    if (!series.has(id)) series.set(id, new Map());
    const entries = series.get(id);
    if (!entries.has(n)) entries.set(n, {links: []});
    return entries.get(n);
  };
  for (const custom of s.overrides) {
    const data = dataFor(custom.key);
    if (data) data.custom = custom;
  }
  for (const link of s.links) {
    if (actualDate && actualDate.get(link.move) > asOf) continue;
    dataFor(link.key)?.links.push(link);
  }
  return series;
}

function scheduledRow(p, n, info, term = p.terms.findLast(t => t.start <= n)) {
  if (!term || !Number.isSafeInteger(n) || n < 0 || (p.kind !== 'bill' && n >= p.count) ||
      (p.kind === 'debt' && n < p.before)) return null;
  const date = p.kind === 'bill' ? recurringDate(term, n) : month(term.date, n - term.start);
  const key = occKey(p.id, n);
  const row = {...p, ...term, key, n, date,
    amount:p.kind === 'debt' && n === p.count - 1 ? p.final : term.amount, ...info?.custom};
  if (!row.date) return null;
  if (date && p.kind === 'bill' && term.interval?.unit === 'Days' && term.convention === 'period-end') {
    row.periodStart = plus(date, 1 - term.interval.value);
    row.periodEnd = date;
  }
  const allocations = info?.links ?? [];
  const paid = allocations.reduce((v, a) => v + BigInt(a.amount), 0n);
  const settlement = allocations.find(a => a.full);
  const effective = settlement ? BigInt(settlement.settledAmount ?? paid) : BigInt(row.amount);
  const pastStop = term.pauseByDate ? row.date >= term.pause : term.stop != null && n >= term.stop;
  const stopped = pastStop || (term.endCount != null && n >= term.endCount) || (term.endDate && row.date > term.endDate);
  if (stopped && (p.kind !== 'bill' || !info)) return null;
  const inactive = Boolean(stopped && !paid);
  return {...row, paid, remaining:row.canceled || inactive ? 0n : effective - paid, ...(inactive ? {inactive} : {})};
}

export function scheduleSlot(s, id, n) {
  const p = s.schedules.find(x => x.id === id);
  if (p?.contracts) return loanBook(s, p).rows.find(row => row.n === n) ?? null;
  if (!p) return null;
  const key = occKey(id, n);
  const custom = s.overrides.find(row => row.key === key);
  const links = s.links.filter(link => link.key === key);
  return scheduledRow(p, n, custom || links.length ? {custom, links} : undefined);
}

function billRows(p, entries, start, end, lookahead) {
  const rows = new Map();
  for (const [i, term] of p.terms.entries()) {
    const startIndex = start ? firstRecurringIndex(term, start) : term.start;
    const stop = Math.min(term.stop ?? Infinity, term.endCount ?? Infinity, p.terms[i + 1]?.start ?? Infinity);
    let later = 0;
    for (let n = startIndex; n < stop; n++) {
      const date = recurringDate(term, n);
      if (!date || (term.endDate && date > term.endDate) || (term.pauseByDate && date >= term.pause) ||
          (date > end && later >= lookahead)) break;
      const row = scheduledRow(p, n, entries?.get(n), term);
      if (row && (!start || row.date >= start) && (row.date <= end || later < lookahead)) {
        rows.set(n, row);
        if (date > end && row.date > end && row.remaining > 0n) later++;
      }
    }
  }
  // Overrides may move a slot into the requested range from either direction.
  for (const [n, info] of entries ?? []) {
    const row = scheduledRow(p, n, info);
    if (row && (!start || start <= row.date) && (lookahead || row.date <= end)) rows.set(n, row);
  }
  return [...rows.values()];
}

const compareOccurrences = (a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key);

export function recurringSlots(s, id, start, end) {
  const p = s.schedules.find(x => x.id === id && x.kind === 'bill');
  check(dateOK(start) && dateOK(end) && start <= end, 'Choose valid recurring payment dates.');
  return p ? billRows(p, occurrenceIndex(s).get(id), start, end, 0).sort(compareOccurrences) : [];
}

export function occurrences(s, day, end = plus(day, 29)) {
  const rows = [], index = occurrenceIndex(s, day);
  for (const p of s.schedules) {
    if (p.contracts) rows.push(...loanBook(s, p, day).rows);
    else if (p.kind === 'bill') rows.push(...billRows(p, index.get(p.id), null, end, 3));
    else {
      for (let n = p.before ?? 0; n < p.count; n++) {
        const row = scheduledRow(p, n, index.get(p.id)?.get(n));
        if (row) rows.push(row);
      }
    }
  }
  if (s.schema === currentSchema) rows.push(...occupationCalendarRows(s, null, end));
  return rows.sort(compareOccurrences);
}

// The original monthly query is part of the signed control totals in v1/v2 files.
function legacyOccurrences(s, day) {
  const rows = [], index = occurrenceIndex(s);
  for (const p of s.schedules) {
    if (p.contracts) {
      rows.push(...loanBook(s, p, day).rows);
      continue;
    }
    const entries = index.get(p.id);
    if (p.kind !== 'bill') {
      for (let n = p.before ?? 0; n < p.count; n++) {
        const row = scheduledRow(p, n, entries?.get(n));
        if (row) rows.push(row);
      }
      continue;
    }
    for (const [i, term] of p.terms.entries()) {
      const stop = Math.min(term.stop ?? Infinity, p.terms[i + 1]?.start ?? Infinity);
      const end = plus(day, 29);
      const months = (Number(end.slice(0, 4)) - Number(term.date.slice(0, 4))) * 12 +
        Number(end.slice(5, 7)) - Number(term.date.slice(5, 7));
      const horizon = term.start + Math.max(0, months) + 1;
      let last = horizon;
      for (const n of entries?.keys() ?? []) last = Math.max(last, n);
      for (let n = term.start, upcoming = 0; n < stop && (n <= last || upcoming < 3); n++) {
        const row = scheduledRow(p, n, entries?.get(n), term);
        if (!row) break;
        rows.push(row);
        if (n >= horizon && row.date >= day && row.remaining > 0n) upcoming++;
      }
    }
  }
  return rows.sort(compareOccurrences);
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
export function legacySummary(s, day) {
  const end = plus(day, 29);
  const accounts = Object.fromEntries([...s.accounts.map(x => x.id), '?'].map(id => [id, balance(s, id, day)]));
  const pending = legacyOccurrences(s, day).filter(row => row.remaining > 0n);
  const loans = s.schedules.filter(p => p.contracts), loanIds = new Set(loans.map(p => p.id));
  const debt = sumRemainders(pending.filter(row => row.kind === 'debt' && !loanIds.has(row.id))) +
    loans.reduce((total, loan) => total + loanBook(s, loan, day).outstanding, 0n);
  const included = pending.filter(row => row.date <= end && (row.date >= day || row.type === 'Out'));
  return {accounts, current:sumAccounts(accounts), debt, real:projection(accounts, included, day, end).at(-1).value};
}

const sumRemainders = rows => rows.reduce((total, row) => total + row.remaining, 0n);
const sumAccounts = accounts => Object.values(accounts).reduce((total, value) => total + value, 0n);
const within = (row, start, end) => row.date >= start && row.date <= end;

function projection(accounts, rows, day, end) {
  const groups = new Map();
  for (const row of rows) {
    const date = row.date < day ? day : row.date;
    if (!groups.has(date)) groups.set(date, []);
    groups.get(date).push(row);
  }
  const length = elapsedDays(day, end) + 1;
  const dates = length <= 366
    ? Array.from({length}, (_, index) => plus(day, index))
    : [...new Set([day, ...groups.keys(), end])].sort();
  const running = {...accounts};
  return dates.map(date => {
    const items = groups.get(date) ?? [];
    for (const row of items) {
      if (row.type !== 'In') running[row.from] -= row.remaining;
      if (row.type !== 'Out') running[row.to] += row.remaining;
    }
    return {date, value:sumAccounts(running), accounts:{...running}, items};
  });
}

function shortagePeriods(points) {
  const shortages = [];
  let period = null;
  for (const point of points) {
    if (!period && point.value < 0n) {
      period = {start:point.date, low:point, recovery:null, items:[]};
      shortages.push(period);
    }
    if (!period) continue;
    for (const item of point.items) period.items.push(item);
    if (point.value < period.low.value) period.low = point;
    if (point.value >= 0n) {
      period.recovery = point.date;
      period = null;
    }
  }
  return shortages;
}

export function summary(s, day = today(s.zone)) {
  const upcomingSettings = s.preferences?.upcoming ?? defaultWindow;
  const forecastSettings = s.preferences?.forecast ?? defaultForecast;
  const upcomingEnd = windowEnd(day, upcomingSettings);
  const end = windowEnd(day, forecastSettings);
  const commitmentEnd = windowEnd(day, defaultWindow);
  const operationalEnd = end > commitmentEnd ? end : commitmentEnd;
  const monthStart = day.slice(0, 7) + '-01';
  const monthEnd = plus(month(monthStart, 1), -1);
  const lastDate = [upcomingEnd, operationalEnd, monthEnd].sort().at(-1);
  const accounts = Object.fromEntries([...s.accounts.map(x => x.id), '?'].map(id => [id, balance(s, id, day)]));
  const current = sumAccounts(accounts);
  const rows = occurrences(s, day, lastDate);
  const pending = rows.filter(o => o.remaining > 0n);
  const due = pending.filter(row => row.type === 'Out' && row.date < day)
    .sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
  const upcoming = pending.filter(row => row.type === 'Out' && row.date >= day);
  const upcomingRows = upcoming.filter(row => row.date <= upcomingEnd);
  const commitments = [...due, ...upcoming.filter(row => row.date <= commitmentEnd)];
  const possibleExpenses = upcoming.filter(row => row.date <= end);
  const possibleIncome = pending.filter(row => row.type === 'In' && within(row, day, end));
  const forecastExpenses = forecastSettings.charges ? possibleExpenses : [];
  const forecastIncome = forecastSettings.income ? possibleIncome : [];
  const transfers = pending.filter(row => row.type === 'Self' && within(row, day, end));
  const points = projection(accounts, [...due, ...forecastExpenses, ...forecastIncome, ...transfers], day, end);
  const operationalPoints = operationalEnd === end && forecastSettings.income && forecastSettings.charges
    ? points
    : projection(accounts, [...due, ...pending.filter(row => within(row, day, operationalEnd))], day, operationalEnd);
  const computed = s.schedules.filter(p => p.contracts);
  const computedIds = new Set(computed.map(p => p.id));
  let contractualDebt = sumRemainders(pending.filter(row => row.kind === 'debt' && !computedIds.has(row.id)));
  let modeledDebt = 0n;
  for (const p of computed) {
    const outstanding = loanBook(s, p, day).outstanding;
    if (p.contracts[0].mode === 'manual') contractualDebt += outstanding;
    else modeledDebt += outstanding;
  }
  const monthRows = rows.filter(row => row.kind === 'bill' && within(row, monthStart, monthEnd) &&
    (!row.inactive && !row.canceled || row.paid > 0n));
  const monthlyRecurring = {start:monthStart, end:monthEnd, rows:monthRows,
    settled:monthRows.reduce((total, row) => total + row.paid, 0n), unpaid:sumRemainders(monthRows)};
  monthlyRecurring.total = monthlyRecurring.settled + monthlyRecurring.unpaid;
  const recurring = s.schedules.filter(p => p.kind === 'bill').reduce((total, p) => {
    const active = p.terms.findLast(t => (t.effective ?? t.date) <= day);
    return total + (active && (!active.pause || day < active.pause) ? BigInt(active.amount) : 0n);
  }, 0n);
  const shortages = shortagePeriods(points);
  return {day, end, accounts, current, rows, due, upcoming, upcomingRows, upcomingEnd, upcomingSettings,
    upcomingTotal:sumRemainders(upcomingRows), overdue:sumRemainders(due),
    commitments, commitmentEnd, cashAfterCommitments:current - sumRemainders(commitments),
    forecastSettings, forecastIncome, forecastExpenses, expected:sumRemainders(forecastIncome),
    expenses:sumRemainders(forecastExpenses), excludedIncome:forecastSettings.income ? 0n : sumRemainders(possibleIncome),
    excludedExpenses:forecastSettings.charges ? 0n : sumRemainders(possibleExpenses),
    lateIncome:pending.filter(row => row.type === 'In' && row.date < day),
    real:points.at(-1).value, low:points.reduce((a, b) => a.value <= b.value ? a : b), short:points.find(point => point.value < 0n),
    points, operationalPoints, shortages, debt:modeledDebt + contractualDebt, modeledDebt, contractualDebt,
    recurring, monthlyRecurring};
}
export function status(o,day){if(o.canceled)return 'Canceled';if(o.inactive)return 'Outside active schedule';if(o.remaining===0n)return o.type==='In'?'Received':o.type==='Self'?'Transferred':'Paid';return (o.paid?'Partial · ':'')+(o.date<day?'Overdue':o.date===day?'Due today':'Upcoming');}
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
  check([1,2,currentSchema].includes(s?.schema)&&s.currency==='COP'&&s.scale===2,'Unsupported ledger format or currency.');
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
      if (p.kind === 'bill') {
        if (t.interval) {
          const cadence = readWindow(t.interval.value, t.interval.unit);
          check(t.interval.value === cadence.value, 'Store a whole payment interval.');
        }
        check(t.convention == null || dayConventions.includes(t.convention),'Invalid payment day convention.');
        check(t.endDate == null || dateOK(t.endDate), 'Choose a valid last payment date.');
        check(t.endCount == null || Number.isSafeInteger(t.endCount) && t.endCount > 0, 'Choose a positive number of charges.');
        check(t.pauseByDate == null || typeof t.pauseByDate === 'boolean' && (!t.pauseByDate || dateOK(t.pause)),
          'Choose a valid recurring payment pause date.');
        check(t.anchorDate == null && t.anchorIndex == null ||
          dateOK(t.anchorDate) && Number.isSafeInteger(t.anchorIndex) && t.anchorIndex >= 0 && t.anchorIndex <= t.start,
        'Invalid payment series anchor.');
        check(recurringDate(t, t.start) === t.date, 'The first due date must match its payment series anchor.');
      }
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
  if(s.schema>=2){
    check(Array.isArray(s.bin)&&Array.isArray(s.subcategories),'Missing catalog or recovery bin.');
    const catalog=new Map(s.subcategories.map(x=>[x.id,x]));check(catalog.size===s.subcategories.length,'Duplicate subcategory identity.');
    for(const sub of s.subcategories)check(ident(sub.id)&&majors.includes(sub.major)&&name(sub.name),'Invalid subcategory.');
    for(const t of s.tags){const sub=catalog.get(t.subId);check(sub&&sub.name===t.sub&&sub.major===t.major,'Broken subcategory reference.');}
  }
  if(s.schema===currentSchema)validateCurrent(s);
  return s;
}
