import {balance, check, dateOK, month, occurrences, plus, slotByKey, tag, uid} from './model.js';
import {activityDetails} from './occupations.js';

export function createReporting() {
  return {splits:[], refunds:[], reviews:[]};
}

const reportState = s => s.reporting ?? createReporting();
const purchase = m => m?.type === 'Out' && m.cashEffect !== 'opening' && !m.unknownDate;
const receipt = m => m?.type === 'In' && m.cashEffect !== 'opening' && !m.unknownDate;
const inPeriod = (date, start, end) => date >= start && date <= end;
const sum = (rows, column) => rows.reduce((total, row) => total + row[column], 0n);
const positive = value => typeof value === 'string' && /^[1-9]\d*$/.test(value);
const identity = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
const validPeriod = (start, end) => check(dateOK(start) && dateOK(end) && start <= end, 'Enter a valid start date and end date.');

export function spendingPortions(s, m) {
  if (!purchase(m)) return [];
  return reportState(s).splits.find(split => split.move === m.id)?.parts ??
    [{id:'', tag:m.tag, jobId:'', amount:m.amount}];
}

export function refundsAgainst(s, moveId) {
  const moves = new Map(s.moves.map(m => [m.id, m]));
  return reportState(s).refunds.filter(row => row.expense === moveId)
    .map(row => ({...row, movement:moves.get(row.credit)}));
}

export function unappliedRefund(s, moveId, exceptId = '') {
  const m = s.moves.find(row => row.id === moveId);
  if (!receipt(m) || m.void) return 0n;
  const recovered = reportState(s).refunds.filter(row =>
    row.credit === moveId && row.id !== exceptId && !s.moves.find(expense => expense.id === row.expense)?.void)
    .reduce((total, row) => total + BigInt(row.amount), 0n);
  const settled = s.links.filter(row => row.move === moveId).reduce((total, row) => total + BigInt(row.amount), 0n);
  return BigInt(m.amount) - recovered - settled;
}

export function validateReporting(s) {
  const r = s.reporting;
  if (!r) return s;
  check(['splits','refunds','reviews'].every(table => Array.isArray(r[table])), 'Missing reporting records.');
  const moves = new Map(s.moves.map(m => [m.id, m]));
  const jobs = s.occupations?.jobs ?? [];
  const splits = new Map(), partIds = new Set(), ids = new Set();
  for (const split of r.splits) {
    const m = moves.get(split.move);
    check(purchase(m) && !splits.has(split.move) && Array.isArray(split.parts) && split.parts.length > 0,
      'A spending allocation must have one original expense and at least one part.');
    let total = 0n;
    for (const part of split.parts) {
      check(identity(part.id) && !partIds.has(part.id) && positive(part.amount) && tag(s,part.tag),
        'Choose a category and positive amount for each spending part.');
      check(part.jobId === '' || jobs.some(job => job.id === part.jobId), 'Choose an existing occupation for each work cost.');
      total += BigInt(part.amount);
      partIds.add(part.id);
    }
    check(total === BigInt(m.amount), 'Spending parts must add up to the original expense. Update its spending allocation before changing the expense amount.');
    splits.set(split.move, split.parts);
  }
  const recovered = new Map(), used = new Map();
  for (const row of r.refunds) {
    const expense = moves.get(row.expense), credit = moves.get(row.credit);
    const parts = splits.get(row.expense) ?? (expense ? [{id:'', amount:expense.amount}] : []);
    const part = parts.find(p => p.id === row.part);
    check(identity(row.id) && !ids.has(row.id) && purchase(expense) && receipt(credit) && part && positive(row.amount),
      'Link a posted refund to an existing expense portion.');
    check(credit.date >= expense.date, 'A refund date must be on or after the original purchase date.');
    if (!expense.void && !credit.void) {
      const key = row.expense + '/' + row.part;
      recovered.set(key, (recovered.get(key) ?? 0n) + BigInt(row.amount));
      used.set(row.credit, (used.get(row.credit) ?? 0n) + BigInt(row.amount));
      const settled = s.links.filter(l => l.move === row.credit).reduce((total,l) => total + BigInt(l.amount),0n);
      check(recovered.get(key) <= BigInt(part.amount), 'The refund exceeds the unrecovered amount of that expense portion.');
      check(used.get(row.credit) + settled <= BigInt(credit.amount), 'The refund exceeds the unapplied amount of the credit.');
    }
    ids.add(row.id);
  }
  for (const review of r.reviews) {
    check(identity(review.id) && !ids.has(review.id) && dateOK(review.savedOn), 'Invalid review identity or date.');
    validPeriod(review.start, review.end);
    check(review.end <= review.savedOn, 'A review date must be on or after the period closes.');
    const figures = ['undefined', 'outstanding', 'overdue', 'gross', 'recovered', 'net', 'previousNet'];
    check(review.figures && figures.every(k => typeof review.figures[k] === 'string' && /^-?\d+$/.test(review.figures[k])) &&
      ['unassigned','outstanding','overdue','spending','priorSpending','earned'].every(key =>
        Array.isArray(review.sources?.[key]) && review.sources[key].every(v => typeof v === 'string')),
      'Invalid month-end review amounts or source records.');
    ids.add(review.id);
  }
  return s;
}

export function setSpendingParts(s, moveId, entries) {
  const reports = structuredClone(reportState(s));
  const previous = reports.splits.find(row => row.move === moveId);
  const locked = refundsAgainst(s,moveId);
  check(entries.length || !locked.length, 'Unlink these refunds before removing the spending allocation.');
  if (!entries.length) {
    reports.splits = reports.splits.filter(row => row.move !== moveId);
    s.reporting = reports;
    return;
  }
  const parts = entries.map(part => ({
    id:part.id || uid(), tag:part.tag, jobId:part.jobId || '', amount:part.amount,
    ...(part.note ? {note:part.note} : {})
  }));
  check(locked.every(row => row.part === '' || parts.some(p => p.id === row.part)), 'Keep the portions with linked refunds, or unlink the refunds first.');
  if (previous) previous.parts = parts;
  else reports.splits.push({move:moveId,parts});
  for (const row of reports.refunds.filter(row => row.expense === moveId && row.part === '')) {
    check(parts.length === 1, 'Assign existing refunds to specific portions before splitting the purchase.');
    row.part = parts[0].id;
  }
  validateReporting({...s,reporting:reports});
  s.reporting = reports;
}

export function addRefundLink(s, expense, part, credit, amount) {
  const reports = reportState(s);
  const original = s.moves.find(m => m.id === expense);
  check(purchase(original) && !original.void, 'Choose an active posted expense.');
  const existing = reports.refunds.find(r => r.expense === expense && r.part === part && r.credit === credit);
  check(!existing, 'This credit is already linked to the selected expense portion.');
  check(positive(amount) && BigInt(amount) <= unappliedRefund(s,credit), 'Choose a positive refund with enough unapplied cash.');
  const row = {id:uid(), expense, part, credit, amount};
  const next = {...reports,refunds:[...reports.refunds,row]};
  validateReporting({...s,reporting:next});
  s.reporting = next;
  return row;
}

export function unlinkRefund(s, id) {
  const r = s.reporting;
  check(r?.refunds.some(row => row.id === id), 'This refund link is no longer available.');
  r.refunds = r.refunds.filter(row => row.id !== id);
}

export function pruneReporting(s, deletedJob = '') {
  if (!s.reporting) return;
  const remainingMoves = new Set(s.moves.map(m => m.id));
  const remainingTags = new Set(s.tags.map(t => t.id));
  s.reporting.splits = s.reporting.splits.filter(row => remainingMoves.has(row.move));
  for (const group of s.reporting.splits) {
    const movement = s.moves.find(m => m.id === group.move);
    for (const part of group.parts) {
      if (deletedJob && part.jobId === deletedJob) part.jobId = '';
      if (!remainingTags.has(part.tag)) part.tag = movement.tag;
    }
  }
  s.reporting.refunds = s.reporting.refunds.filter(row => remainingMoves.has(row.expense) && remainingMoves.has(row.credit));
}

function rowInfo(s, m, part) {
  const t = tag(s,part.tag);
  return {
    expense:m.id, part:part.id, subId:t?.subId ?? t?.sub ?? '', sub:t?.sub ?? '',
    concept:t?.name ?? '', major:t?.major ?? '', tag:part.tag, jobId:part.jobId
  };
}

export function spendingRows(s, start, end) {
  validPeriod(start,end);
  const moves = new Map(s.moves.map(m => [m.id, m]));
  const rows = [];
  for (const m of moves.values()) {
    if (purchase(m) && !m.void && inPeriod(m.date,start,end)) {
      for (const part of spendingPortions(s,m)) {
        rows.push({...rowInfo(s,m,part), id:m.id+'/'+part.id, move:m.id, date:m.date, gross:BigInt(part.amount), recovered:0n, net:BigInt(part.amount)});
      }
    }
  }
  for (const r of reportState(s).refunds) {
    const expense = moves.get(r.expense), credit = moves.get(r.credit);
    if (!purchase(expense) || !receipt(credit) || expense.void || credit.void || !inPeriod(credit.date,start,end)) continue;
    const part = spendingPortions(s,expense).find(p => p.id === r.part);
    if (part) rows.push({...rowInfo(s,expense,part),id:r.id,move:credit.id,date:credit.date,gross:0n,recovered:BigInt(r.amount),net:-BigInt(r.amount)});
  }
  return rows.sort((a,b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

export function spendingReport(s, start, end) {
  const rows = spendingRows(s,start,end);
  return {rows,gross:sum(rows,'gross'),recovered:sum(rows,'recovered'),net:sum(rows,'net')};
}

export function spendingComparison(s, current, previous) {
  const a = spendingReport(s,current.start,current.end), b = spendingReport(s,previous.start,previous.end);
  const groups = new Map(), categories = new Map();
  for (const [period, rows] of [['current',a.rows],['previous',b.rows]]) {
    for (const row of rows) {
      const key = JSON.stringify([row.subId,row.concept]);
      const group = groups.get(key) ?? {key,subId:row.subId,sub:row.sub,major:row.major,concept:row.concept,current:0n,previous:0n,currentRows:[],previousRows:[]};
      group[period] += row.net;
      group[period+'Rows'].push(row);
      groups.set(key,group);
      const category = categories.get(row.subId) ?? {key:row.subId,sub:row.sub,major:row.major,current:0n,previous:0n,currentRows:[],previousRows:[]};
      category[period] += row.net;
      category[period+'Rows'].push(row);
      categories.set(row.subId,category);
    }
  }
  const cmp = (value, baseline) => {
    const difference = value - baseline;
    const denominator = baseline < 0n ? -baseline : baseline;
    return {difference, percentage:denominator === 0n ? null : difference * 10000n / denominator};
  };
  return {
    current:a, previous:b, ...cmp(a.net,b.net),
    categories:[...categories.values()].map(g => ({...g, ...cmp(g.current,g.previous)})).sort((x,y) => x.sub.localeCompare(y.sub)),
    groups:[...groups.values()].map(g => ({...g, ...cmp(g.current,g.previous)}))
      .sort((x,y) => x.sub.localeCompare(y.sub) || x.concept.localeCompare(y.concept))
  };
}

export function earningsReport(s, start, end, earnings) {
  validPeriod(start,end);
  const costs = spendingRows(s,start,end);
  const grouped = new Map((s.occupations?.jobs ?? []).map(j => [j.id, {
    id:j.id, name:j.name, gross:0n, fees:0n, costs:0n, minutes:0n, received:0n, incomplete:false, earnings:[], costRows:[], receipts:[]
  }]));
  for (const row of earnings.filter(r => inPeriod(r.workDate,start,end))) {
    const group = grouped.get(row.job);
    if (!group) continue;
    group.gross += BigInt(row.gross);
    group.fees += BigInt(row.fees ?? 0);
    if (row.minutes != null) group.minutes += BigInt(row.minutes);
    else if (row.kind !== 'bonus') group.incomplete = true;
    group.earnings.push(row);
  }
  const payouts = new Map((s.occupations?.payouts ?? []).map(payout => [payout.id, payout.job]));
  const moves = new Map(s.moves.map(m => [m.id,m]));
  for (const link of s.links) {
    const group = grouped.get(payouts.get(link.key.split('/')[0]));
    const m = moves.get(link.move);
    if (group && receipt(m) && !m.void && inPeriod(m.date,start,end)) {
      group.received += BigInt(link.amount);
      group.receipts.push({move:m.id,date:m.date,amount:BigInt(link.amount)});
    }
  }
  const unallocated = [];
  for (const row of costs) {
    const group = grouped.get(row.jobId);
    if (!group) unallocated.push(row);
    else { group.costs += row.net; group.costRows.push(row); }
  }
  const jobs = [...grouped.values()].map(group => {
    const net = group.gross - group.fees - group.costs;
    const sign = net < 0n ? -1n : 1n, abs = net * sign;
    const perHour = group.minutes > 0n && !group.incomplete ? sign * (abs * 60n + group.minutes / 2n) / group.minutes : null;
    return {...group,net,perHour};
  });
  return {jobs,unallocated,unallocatedNet:sum(unallocated,'net')};
}

export function calendarEvents(s, start, end, earnings = []) {
  validPeriod(start,end);
  const rows = occurrences(s,start,end).filter(o => inPeriod(o.date,start,end));
  const events = rows.map(o => ({
    id:o.key, date:o.date, kind:o.kind === 'bill' ? 'Recurring payment' : o.kind === 'debt' ? 'Debt installment' : o.type === 'In' ? 'Expected payday' : o.type === 'Self' ? 'Planned transfer' : 'Planned expense',
    name:tag(s,o.tag)?.name ?? 'Scheduled item', amount:BigInt(o.amount), remaining:o.remaining, canceled:o.canceled, action:o.occupation ? 'occWorkPayout' : 'occ', sourceId:o.occupation ? o.id : o.key
  }));
  for (const m of s.moves) {
    if (!m.void && !m.unknownDate && m.cashEffect !== 'opening' && inPeriod(m.date,start,end)) {
      events.push({id:m.id,date:m.date,kind:'Actual transaction',name:tag(s,m.tag)?.name ?? m.type,
        amount:BigInt(m.amount) * (m.type === 'Out' ? -1n : 1n),action:'movement'});
    }
  }
  const planned = (s.occupations?.activities ?? []).filter(row => row.planned);
  for (const work of [...earnings,...planned]) {
    if (inPeriod(work.workDate,start,end)) {
      events.push({id:work.id,date:work.workDate,kind:work.planned ? 'Planned work' : 'Work activity',name:work.concept,amount:BigInt(work.gross),action:'occWorkActivity',sourceId:work.id,jobId:work.job});
    }
  }
  return events.sort((a,b)=>a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
}

export function monthBounds(date) {
  const start = date.slice(0,7) + '-01';
  return {start,end:plus(month(start,1),-1)};
}

export function monthReview(s, start, end, earnings = []) {
  validPeriod(start,end);
  const actual = spendingReport(s,start,end), previous = monthBounds(month(start,-1)), prior = spendingReport(s,previous.start,previous.end);
  const asOfMoves = s.moves.filter(m => m.date <= end);
  const moveIds = new Set(asOfMoves.map(m => m.id));
  const historical = {...s,moves:asOfMoves,links:s.links.filter(l => moveIds.has(l.move))};
  const open = occurrences(historical,end,end).filter(row => row.remaining > 0n && row.date <= end);
  const earnedButDueLater = new Map();
  for (const work of earnings) {
    if (!work.plan || work.workDate > end || work.dueDate <= end) continue;
    const remaining = activityDetails(historical,work).remaining;
    if (remaining > 0n) earnedButDueLater.set(work.plan,(earnedButDueLater.get(work.plan) ?? 0n)+remaining);
  }
  const outstanding = open.filter(o => o.type === 'In'), overdue = open.filter(o => o.type === 'Out' && o.date < end);
  for (const [plan,remaining] of earnedButDueLater) {
    const row = slotByKey(historical,plan+'/0');
    if (row?.date > end && row.remaining > 0n) outstanding.push({...row,remaining:remaining < row.remaining ? remaining : row.remaining});
  }
  const unassigned = asOfMoves.filter(m => !m.void && m.cashEffect !== 'opening' && (m.from === '?' || m.to === '?'));
  const figures = {
    undefined:String(balance(historical,'?',end)), outstanding:String(sum(outstanding,'remaining')),
    overdue:String(sum(overdue,'remaining')), gross:String(actual.gross), recovered:String(actual.recovered),
    net:String(actual.net), previousNet:String(prior.net)
  };
  const source = values => JSON.stringify(values.map(v=>v == null ? null : String(v)));
  const moneySource = m => source([m.id,m.date,m.amount,m.type,m.from,m.to,m.tag,m.cashEffect]);
  const scheduleSource = o => source([o.key,o.date,o.remaining,o.from,o.to,o.tag]);
  const spendSource = row => source([row.id,row.date,row.gross,row.recovered,row.subId,row.concept,row.jobId]);
  const sources = {
    unassigned:unassigned.map(moneySource).sort(),
    outstanding:outstanding.map(scheduleSource).sort(),
    overdue:overdue.map(scheduleSource).sort(),
    spending:actual.rows.map(spendSource).sort(),
    priorSpending:prior.rows.map(spendSource).sort(),
    earned:earnings.filter(x => inPeriod(x.workDate,start,end)).map(x => source([x.id,x.job,x.workDate,x.gross,x.fees,x.minutes,x.concept,x.dueDate])).sort()
  };
  return {start,end,figures,sources,unassigned,outstanding,overdue,previous,actual,prior};
}

export function reviewChanges(saved, current) {
  return Object.keys(current.sources).filter(key => JSON.stringify(saved.sources[key]) !== JSON.stringify(current.sources[key]));
}

export function saveMonthReview(s, start, end, savedOn, earnings) {
  const review = monthReview(s,start,end,earnings);
  const entry = {id:uid(),start,end,savedOn,figures:review.figures,sources:review.sources};
  (s.reporting ??= createReporting()).reviews.push(entry);
  validateReporting(s);
  return entry;
}
