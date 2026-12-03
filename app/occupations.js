import {allocate, check, dateOK, month, occKey, plus, slotByKey, uid} from './model.js';
import {classify} from './management.js';

const dayMs = 86_400_000;
const DAYS = [0, 1, 2, 3, 4, 5, 6];
const WEEKDAYS = [1, 2, 3, 4, 5];
const MODES = ['manual', 'daily', 'weekly', 'fortnightly', 'monthly', 'twice', 'custom'];
const sum = rows => rows.reduce((total, value) => total + BigInt(value), 0n);
const clamp = (value, floor = 0n) => value < floor ? floor : value;
const interval = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / dayMs);
const dayOfWeek = date => new Date(date + 'T12:00:00Z').getUTCDay();
const monthStart = date => date.slice(0, 7) + '-01';
const monthEnd = date => plus(month(monthStart(date), 1), -1);
const maxDate = (a, b) => a > b ? a : b;
const minDate = (a, b) => a < b ? a : b;
const asMoney = value => typeof value === 'string' && /^\d+$/.test(value);
const table = (s, name) => s.occupations?.[name] ?? [];
const byId = (s, name, id) => table(s, name).find(row => row.id === id);

export function blankOccupations() {
  return {profileName: '', jobs: [], activities: [], payouts: [], bonuses: [], goals: []};
}

function classification(s, concept, previous) {
  let sub = s.subcategories.find(row => row.major === 'Planned' && row.name === 'Work income');
  return classify(s, 'Planned', sub?.id ?? '+', 'Work income', concept, previous);
}

export function occupation(s, id) {
  const job = byId(s, 'jobs', id);
  check(job, 'This occupation is no longer available.');
  return job;
}

export function saveOccupation(s, data, id = uid()) {
  const old = byId(s, 'jobs', id);
  const terms = {...data, id, name: data.name.trim()};
  const effective = terms.effective || terms.start;
  const paydayTerms = {effective, rule: terms.rule, account: terms.account, payer: terms.payer, workdays: terms.workdays};
  const history = old?.payHistory ?? [];
  terms.payHistory = old
    ? [...history.filter(row => row.effective !== effective), paydayTerms].sort((a, b) => a.effective.localeCompare(b.effective))
    : [paydayTerms];
  delete terms.effective;
  terms.tag = classification(s, terms.name + ' payout', old?.tag);
  if (old) Object.assign(old, terms);
  else s.occupations.jobs.push(terms);
  return id;
}

function workingDay(job, rule, date) {
  return (job.workdays ?? WEEKDAYS).includes(dayOfWeek(date)) && !rule.holidays?.includes(date);
}

function adjusted(job, rule, date) {
  if (!rule.adjust || rule.adjust === 'none') return date;
  const step = rule.adjust === 'previous' ? -1 : 1;
  for (let i = 0; i < 370; i++, date = plus(date, step)) {
    if (workingDay(job, rule, date)) return date;
  }
  return date;
}

function calendarEvents(job, rule, start, end, effective, next) {
  if (rule.mode === 'manual' || end < start) return [];
  const anchor = rule.anchor || job.start;
  let scanStart = rule.adjust && rule.adjust !== 'none' ? plus(start, -31) : start;
  let scanEnd = rule.adjust && rule.adjust !== 'none' ? plus(end, 31) : end;
  for (const [code, target] of Object.entries(rule.overrides ?? {})) {
    if (target < start || target > end) continue;
    scanStart = minDate(scanStart, code.slice(0, 10));
    scanEnd = maxDate(scanEnd, code.slice(0, 10));
  }
  const from = maxDate(effective || job.start, maxDate(job.start, scanStart));
  const activeThrough = next ? minDate(job.end || scanEnd, plus(next, -1)) : job.end || scanEnd;
  const until = minDate(activeThrough, scanEnd);
  if (until < from) return [];
  const events = [];
  const add = (original, index = 0, total = 1, explicitDate = '') => {
    if (original < from || original > until) return;
    const code = original + '-' + index;
    const date = explicitDate || rule.overrides?.[code] || adjusted(job, rule, original);
    if (date >= start && date <= end) events.push({original, date, code, index, total});
  };
  if (rule.mode === 'custom') {
    for (const item of rule.dates ?? []) {
      if (typeof item === 'string') add(item);
      else add(item.original, item.index ?? 0, item.total ?? 1, item.date);
    }
  } else if (rule.mode === 'monthly' || rule.mode === 'twice') {
    const values = rule.mode === 'twice' ? rule.days : [rule.days[0]];
    for (let cursor = monthStart(from); cursor <= until; cursor = month(cursor, 1)) {
      const last = Number(monthEnd(cursor).slice(-2));
      values.forEach((value, i) => add(cursor.slice(0, 8) + String(Math.min(value, last)).padStart(2, '0'), i, values.length));
    }
  } else if (rule.mode === 'daily') {
    for (let date = from; date <= until; date = plus(date, 1)) {
      if (workingDay(job, rule, date)) add(date);
    }
  } else {
    const step = rule.mode === 'fortnightly' ? 14 : 7;
    const startIndex = Math.max(0, Math.ceil(interval(anchor, from) / step));
    for (let date = plus(anchor, startIndex * step); date <= until; date = plus(date, step)) add(date);
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code));
}

export function payCalendar(job, start, end) {
  const history = job.payHistory?.length ? job.payHistory : [{effective: job.start, rule: job.rule, account: job.account, payer: job.payer}];
  const events = history.flatMap((terms, index) => {
    const next = history[index + 1]?.effective;
    return calendarEvents({...job, workdays: terms.workdays ?? job.workdays}, terms.rule, start, end, terms.effective, next)
      .map(event => {
        const amount = BigInt(terms.rule.fixed ?? '0');
        const installment = terms.rule.split ? amount / BigInt(event.total) : amount;
        const residue = terms.rule.split && event.index === event.total - 1 ? amount % BigInt(event.total) : 0n;
        return {...event, id: job.id + '-pay-' + event.code, amount: installment + residue, account: terms.account, payer: terms.payer};
      });
  });
  return events.sort((a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code));
}

export function payTermsFor(job, workDate) {
  return (job.payHistory ?? []).findLast(item => item.effective <= workDate) ?? job;
}

export function suggestedPayday(job, workDate) {
  const terms = payTermsFor(job, workDate);
  const first = plus(workDate, Number(terms.rule.lag ?? 0) + Number(terms.rule.cutoff ?? 0));
  return payCalendar(job, first, plus(first, 380))[0] ?? null;
}

export function occupationCalendarRows(s, start, end) {
  const materialized = new Set(table(s, 'payouts').map(payout => payout.id));
  const rows = [];
  for (const job of table(s, 'jobs')) {
    for (const event of payCalendar(job, start ?? job.start, end)) {
      if (event.amount <= 0n || materialized.has(event.id)) continue;
      rows.push({
        id: event.id, key: occKey(event.id, 0), n: 0, date: event.date,
        kind: 'plan', type: 'In', from: event.payer, to: event.account,
        amount: String(event.amount), remaining: event.amount, paid: 0n,
        tag: job.tag, occupation: job.id, payEvent: true
      });
    }
  }
  return rows;
}

function eventById(s, id) {
  for (const job of table(s, 'jobs')) {
    if (!id.startsWith(job.id + '-pay-')) continue;
    const original = id.slice(job.id.length + 5, job.id.length + 15);
    if (!dateOK(original)) continue;
    const event = payCalendar(job, plus(original, -370), plus(original, 370)).find(row => row.id === id);
    if (event) return {job, event};
  }
  return null;
}

function payoutState(s, id) {
  return byId(s, 'payouts', id);
}

function payoutFor(s, job, date, event, covered = false) {
  let id = event?.id ?? job.id + '-batch-' + date;
  let payout = payoutState(s, id);
  if (payout && (payout.date !== date || payout.canceled || !covered && s.links.some(link => link.key === occKey(id, 0) && link.full))) {
    check(!covered, 'This fixed payday has moved or was canceled. Enter the earnings as a separate payout.');
    const supplemental = table(s, 'payouts').find(row => row.supplementTo === id && row.date === date
      && !s.links.some(link => link.key === occKey(row.id, 0) && link.full));
    if (supplemental) return supplemental;
    const supplementTo = id;
    id = job.id + '-extra-' + uid();
    payout = {id, job: job.id, date, base: '0', account: event?.account ?? job.account, payer: event?.payer ?? job.payer, supplementTo};
    s.occupations.payouts.push(payout);
  }
  if (!payout) {
    payout = {id, job: job.id, date, base: String(event?.amount ?? 0n), account: event?.account ?? job.account, payer: event?.payer ?? job.payer};
    s.occupations.payouts.push(payout);
  }
  return payout;
}

const net = activity => clamp(BigInt(activity.gross) - BigInt(activity.fees));
const components = (s, payout) => table(s, 'activities').filter(row => row.plan === payout.id && !row.planned);
const historicalComponents = (s, payout) => table(s, 'activities').filter(row => row.receiptPlans?.includes(payout.id) && !row.planned);
const relatesToPayout = (activity, id) => activity.plan === id || activity.receiptPlans?.includes(id) || activity.coveredPlan === id;

function carriedCash(s, activity, payoutId = null) {
  const prior = activity.receiptPlans ?? [];
  if (!prior.length) return 0n;
  const keys = new Set((payoutId ? prior.filter(id => id === payoutId) : prior).map(id => occKey(id, 0)));
  return sum(s.links.filter(link => keys.has(link.key))
    .flatMap(link => (link.parts ?? []).filter(part => part.activity === activity.id).map(part => part.amount)));
}

const unpaidBasis = (s, activity) => clamp(net(activity) - carriedCash(s, activity));

function syncPayout(s, payout) {
  const job = occupation(s, payout.job);
  const key = occKey(payout.id, 0);
  const links = s.links.filter(item => item.key === key);
  const actual = sum(links.map(item => item.amount));
  if (payout.canceled) return null;
  const items = components(s, payout);
  const historical = historicalComponents(s, payout);
  const coveredMoved = table(s, 'activities').filter(activity => activity.coveredPlan === payout.id && activity.plan !== payout.id);
  const expected = BigInt(payout.base) + sum(items.filter(item => !item.covered).map(item => unpaidBasis(s, item)))
    + sum(historical.map(item => carriedCash(s, item, payout.id)))
    - sum(items.filter(item => item.covered).map(item => item.fees)) - sum(coveredMoved.map(item => item.coveredGross));
  check(expected >= 0n, 'Payout balances cannot be negative. Review the original salary coverage.');
  const existing = s.schedules.find(row => row.id === payout.id);
  if (!expected && !actual) {
    s.schedules = s.schedules.filter(row => row.id !== payout.id);
    s.overrides = s.overrides.filter(row => row.key !== key);
    if (!table(s, 'activities').some(activity => relatesToPayout(activity, payout.id))) {
      s.occupations.payouts = table(s, 'payouts').filter(row => row.id !== payout.id);
    }
    return null;
  }
  const value = expected > actual ? expected : actual;
  const terms = {start: 0, date: payout.date, amount: String(value), from: payout.payer, to: payout.account, tag: job.tag};
  if (existing) existing.terms = [terms];
  else s.schedules.push({id: payout.id, kind: 'plan', type: 'In', count: 1, before: 0, terms: [terms], occupation: job.id, payout: payout.id});
  return slotByKey(s, key);
}

export function materializePayout(s, id) {
  const existing = payoutState(s, id);
  if (existing) return existing;
  const found = eventById(s, id);
  check(found && found.event.amount > 0n, 'This planned payday is no longer available.');
  const payout = payoutFor(s, found.job, found.event.date, found.event);
  syncPayout(s, payout);
  return payout;
}

function allocatedByActivity(s, payout) {
  const paid = new Map();
  const events = [];
  if (!payout) return {paid, events, total: 0n};
  const rows = components(s, payout);
  const historical = historicalComponents(s, payout);
  for (const link of s.links.filter(item => item.key === occKey(payout.id, 0))) {
    const move = s.moves.find(item => item.id === link.move && !item.void);
    if (!move) continue;
    let remaining = BigInt(link.amount);
    const listed = new Set();
    const add = (activity, wanted) => {
      const used = paid.get(activity.id) ?? 0n;
      const limit = activity.plan === payout.id ? unpaidBasis(s, activity) : carriedCash(s, activity, payout.id);
      const left = clamp(limit - used);
      const use = [remaining, left, wanted].reduce((a, b) => a < b ? a : b);
      if (use > 0n) {
        paid.set(activity.id, used + use);
        events.push({activity: activity.id, move: move.id, link: link.id, date: move.date, amount: use});
        remaining -= use;
      }
    };
    for (const part of link.parts ?? []) {
      const activity = rows.find(row => row.id === part.activity) ?? historical.find(row => row.id === part.activity);
      if (activity) {
        listed.add(activity.id);
        add(activity, BigInt(part.amount));
      }
    }
    if (!Array.isArray(link.parts)) {
      for (const activity of rows) {
        if (!listed.has(activity.id)) add(activity, remaining);
      }
    }
    if (remaining) events.push({activity: null, move: move.id, link: link.id, date: move.date, amount: remaining});
  }
  return {paid, events, total: sum(events.map(event => event.amount))};
}

export function payoutDetails(s, id) {
  const payout = payoutState(s, id);
  if (!payout) return null;
  const row = slotByKey(s, occKey(id, 0));
  const items = components(s, payout);
  const receipt = allocatedByActivity(s, payout);
  return {
    payout, row, items, receipt, gross: BigInt(payout.base) + sum(items.filter(item => !item.covered).map(item => item.gross)),
    fees: sum(items.map(item => item.fees)), carried: sum(items.map(item => carriedCash(s, item)))
  };
}

export function activityDetails(s, activity) {
  const payout = payoutDetails(s, activity.plan);
  const carried = (activity.receiptPlans ?? []).map(id => allocatedByActivity(s, payoutState(s, id)));
  const paid = (payout?.receipt.paid.get(activity.id) ?? 0n) + sum(carried.map(receipt => receipt.paid.get(activity.id) ?? 0n));
  const raw = clamp(net(activity) - paid);
  const remaining = activity.planned ? 0n : payout?.row?.remaining === 0n && !payout.row.canceled ? 0n : raw;
  const events = [...carried.flatMap(receipt => receipt.events), ...(payout?.receipt.events ?? [])]
    .filter(event => event.activity === activity.id);
  return {paid, remaining, events};
}

export function earnedRows(s) {
  return table(s, 'activities').filter(activity => !activity.planned).map(activity => ({
    ...activity, gross: BigInt(activity.gross), fees: BigInt(activity.fees)
  }));
}

function freezeReceipts(s, payout) {
  const receipt = allocatedByActivity(s, payout);
  for (const link of s.links.filter(item => item.key === occKey(payout.id, 0))) {
    link.parts = receipt.events.filter(event => event.link === link.id && event.activity)
      .map(event => ({activity: event.activity, amount: String(event.amount)}));
  }
  return receipt;
}

export function saveActivity(s, data, id = uid()) {
  const job = occupation(s, data.job);
  const old = byId(s, 'activities', id);
  const existing = old ? activityDetails(s, old) : null;
  const actual = existing?.paid ?? 0n;
  const planned = Boolean(data.planned);
  check(!actual || data.job === old.job && !planned, 'Unlink the receipt before changing its occupation or marking it planned.');
  check(!actual || net(data) >= actual, 'Correct the posted amount before reducing earnings below the allocated cash.');
  const previous = payoutState(s, old?.plan);
  const unchangedPayout = previous && old.job === data.job && old.dueDate === data.dueDate;
  const event = data.event ? suggestedPayday(job, data.workDate) : null;
  check(!data.event || event?.id === data.event && event.date === data.dueDate, 'The suggested payday changed. Review the selected date.');
  check(!unchangedPayout || !old.planned || planned || !s.links.some(link => link.key === occKey(previous.id, 0) && link.full),
    'Choose a new payout date for work confirmed after this payout was settled.');
  check(!actual || unchangedPayout || existing.remaining > 0n, 'Only an unpaid remainder can be moved to another payday.');
  const sameJob = old?.job === job.id;
  const row = {...data, id, concept: data.concept.trim(), planned, receiptPlans: sameJob ? old?.receiptPlans ?? [] : [],
    coveredPlan: sameJob ? old?.coveredPlan ?? '' : '', coveredGross: sameJob ? old?.coveredGross ?? '0' : '0'};
  if (previous && !unchangedPayout && sameJob) {
    if (actual) {
      const receipts = freezeReceipts(s, previous);
      if (receipts.paid.has(id)) row.receiptPlans = [...row.receiptPlans, previous.id];
    }
    if (old.covered) {
      row.coveredPlan = previous.id;
      row.coveredGross = old.gross;
      row.covered = false;
    }
  }
  check(!row.covered || event && event.amount > 0n || unchangedPayout && BigInt(previous.base) > 0n, 'Choose a fixed payday to cover this earnings amount.');
  const payout = unchangedPayout ? previous : payoutFor(s, job, data.dueDate, event, row.covered);
  check(!row.receiptPlans.includes(payout.id), 'Choose a different payout date, or unlink its earlier receipt before moving this remainder back.');
  row.plan = payout.id;
  const priorCoverage = payoutState(s, old?.coveredPlan);
  if (old) Object.assign(old, row);
  else s.occupations.activities.push(row);
  if (row.covered) {
    const covered = sum(components(s, payout).filter(item => item.covered).map(item => item.gross))
      + sum(table(s, 'activities').filter(item => item.coveredPlan === payout.id && item.plan !== payout.id).map(item => item.coveredGross));
    check(covered <= BigInt(payout.base), 'The earnings exceed this fixed payout. Select additional earnings or lower the covered amount.');
  }
  syncPayout(s, payout);
  if (previous && previous !== payout) syncPayout(s, previous);
  if (priorCoverage && priorCoverage !== previous && priorCoverage !== payout) syncPayout(s, priorCoverage);
  return id;
}

export function refreshOccupationPayouts(s) {
  const activities = table(s, 'activities').filter(activity => activity.receiptPlans?.length);
  if (!activities.length) return;
  const ids = new Set(activities.flatMap(activity => [activity.plan, ...activity.receiptPlans]));
  for (const id of ids) {
    const payout = payoutState(s, id);
    if (payout) syncPayout(s, payout);
  }
}

function available(s, move) {
  return BigInt(move.amount) - sum(s.links.filter(link => link.move === move.id).map(link => link.amount));
}

export function payoutReceipt(s, data) {
  const applied = BigInt(data.amount);
  check(applied > 0n, 'Enter a positive receipt amount.');
  const payout = materializePayout(s, data.payout);
  const row = slotByKey(s, occKey(payout.id, 0));
  if (data.move) {
    const match = s.links.find(link => link.move === data.move && link.key === row?.key);
    if (match) {
      check(BigInt(match.amount) === applied && Boolean(match.full) === Boolean(data.full), 'Unlink the earlier amount before changing this deposit’s allocation.');
      return data.move;
    }
  }
  check(row && row.remaining > 0n, 'This payout has no open amount to receive.');
  let move = data.move ? s.moves.find(item => item.id === data.move) : null;
  if (data.move) {
    check(move && !move.void && move.type === 'In' && move.cashEffect !== 'opening' && available(s, move) >= applied, 'Select an incoming movement with sufficient unallocated cash.');
    check(payout.account === '?' || move.to === payout.account, 'The deposit destination differs from the payout account. Update the payout or record the receipt separately.');
  } else {
    check(dateOK(data.date) && (!data.today || data.date <= data.today), 'Choose today or a past receipt date.');
    check(data.account === '?' || s.accounts.some(account => account.id === data.account && account.date <= data.date), 'Choose an account open on the actual receipt date.');
    move = {
      id: data.moveId ?? uid(), type: 'In', from: payout.payer, to: data.account, tag: row.tag,
      date: data.date, amount: String(applied), notes: data.notes || '', void: false
    };
    s.moves.push(move);
  }
  const component = data.activity ? byId(s, 'activities', data.activity) : null;
  if (data.activity) {
    check(component && component.plan === payout.id, 'This activity belongs to another payout.');
    const remaining = activityDetails(s, component).remaining;
    check(!component.planned && (data.full || applied <= remaining), 'The receipt exceeds this activity’s unpaid amount.');
  }
  allocate(s, move, row, applied, Boolean(data.full));
  if (component) s.links.at(-1).parts = [{activity: component.id, amount: String(applied)}];
  return move.id;
}

export function moveReceiptDetails(s, id) {
  return table(s, 'payouts').flatMap(payout => allocatedByActivity(s, payout).events
    .filter(event => event.move === id)
    .map(event => ({...event, payout, activity: byId(s, 'activities', event.activity)})));
}

export function reschedulePayout(s, id, date, account) {
  const payout = materializePayout(s, id);
  check(dateOK(date), 'Enter a valid expected payout date.');
  check(account === '?' || s.accounts.some(row => row.id === account), 'Choose an account or Undefined.');
  const row = slotByKey(s, occKey(id, 0));
  check(!row || row.remaining > 0n, 'Only an open payout can be rescheduled.');
  payout.date = date;
  payout.account = account;
  for (const activity of table(s, 'activities').filter(item => item.plan === id)) {
    activity.dueDate = date;
    activity.timing = 'custom';
    activity.event = null;
  }
  syncPayout(s, payout);
}

export function removeOccupationRecord(s, kind, id) {
  const job = kind === 'jobs' ? occupation(s, id) : null;
  const activity = kind === 'activities' ? byId(s, 'activities', id) : null;
  const selectedPayout = kind === 'payouts' ? payoutState(s, id) : null;
  check(job || activity || byId(s, kind, id), 'This item is no longer available.');
  const affected = table(s, 'activities').filter(item => item.id === activity?.id || item.job === job?.id
    || kind === 'bonuses' && item.bonusRule === id || kind === 'payouts' && item.plan === id);
  const removed = new Set(affected.map(item => item.id));
  const payouts = new Set(affected.flatMap(item => [item.plan, ...(item.receiptPlans ?? []), ...(item.coveredPlan ? [item.coveredPlan] : [])]));
  if (selectedPayout) payouts.add(selectedPayout.id);
  if (job) {
    for (const payout of table(s, 'payouts').filter(item => item.job === id)) payouts.add(payout.id);
    s.occupations.bonuses = table(s, 'bonuses').filter(item => item.job !== id);
    for (const goal of table(s, 'goals')) {
      if (goal.jobs.includes(id)) {
        goal.jobs = goal.jobs.filter(jobId => jobId !== id);
        if (!goal.jobs.length) goal.inactive = true;
      }
    }
  }
  const snapshots = new Map([...payouts].map(payoutId => [payoutId, allocatedByActivity(s, payoutState(s, payoutId)).events]));
  s.occupations.activities = table(s, 'activities').filter(item => !removed.has(item.id));
  if (['jobs', 'bonuses', 'goals'].includes(kind)) s.occupations[kind] = table(s, kind).filter(item => item.id !== id);
  for (const payoutId of payouts) {
    const payout = payoutState(s, payoutId);
    const key = occKey(payoutId, 0);
    if (job || selectedPayout?.id === payoutId) {
      s.schedules = s.schedules.filter(item => item.id !== payoutId);
      s.overrides = s.overrides.filter(item => item.key !== key);
      s.links = s.links.filter(item => item.key !== key);
      if (selectedPayout && selectedPayout.base !== '0') {
        selectedPayout.canceled = true;
      } else {
        const moved = selectedPayout ? forgetPreviousPayout(s, payoutId) : [];
        s.occupations.payouts = table(s, 'payouts').filter(item => item.id !== payoutId);
        for (const id of new Set(moved)) {
          const destination = payoutState(s, id);
          if (destination) syncPayout(s, destination);
        }
      }
      continue;
    }
    const receipts = snapshots.get(payoutId);
    s.links = s.links.flatMap(link => {
      if (link.key !== key) return [link];
      const parts = receipts.filter(part => part.link === link.id && part.activity);
      const deduction = sum(parts.filter(part => removed.has(part.activity)).map(part => part.amount));
      if (!deduction) return [link];
      const amount = BigInt(link.amount) - deduction;
      if (amount <= 0n) return [];
      const remaining = {...link, amount: String(amount), full: false, parts: parts
        .filter(part => !removed.has(part.activity))
        .map(part => ({activity: part.activity, amount: String(part.amount)}))};
      delete remaining.settledAmount;
      return [remaining];
    });
    if (payout) syncPayout(s, payout);
  }
  refreshOccupationPayouts(s);
}

export function occupationDependencies(s, kind, id) {
  const items = table(s, 'activities').filter(item => kind === 'jobs' ? item.job === id : kind === 'bonuses' ? item.bonusRule === id : kind === 'payouts' ? relatesToPayout(item, id) : item.id === id);
  const itemIds = new Set(items.map(item => item.id));
  const payouts = table(s, 'payouts').filter(payout => items.some(item => relatesToPayout(item, payout.id)) || kind === 'jobs' && payout.job === id || kind === 'payouts' && payout.id === id);
  const remaining = sum(items.map(activity => activityDetails(s, activity).remaining));
  const receipts = [...new Set(payouts.flatMap(payout => allocatedByActivity(s, payout).events
    .filter(event => kind === 'jobs' || !event.activity || itemIds.has(event.activity))
    .map(event => event.move)))];
  return {items, payouts, remaining, receipts};
}

function forgetPreviousPayout(s, payoutId) {
  const affected = table(s, 'activities').filter(item => item.receiptPlans?.includes(payoutId) || item.coveredPlan === payoutId);
  for (const activity of affected) {
    if (activity.receiptPlans?.includes(payoutId)) activity.receiptPlans = activity.receiptPlans.filter(id => id !== payoutId);
    if (activity.coveredPlan === payoutId) {
      activity.coveredPlan = '';
      activity.coveredGross = '0';
    }
  }
  return affected.map(activity => activity.plan);
}

export function repairOccupationReferences(s, {removedAccounts = [], removedParties = [], removedSchedules = [], reassign} = {}) {
  const keepAccounts = new Set(s.accounts.map(account => account.id));
  const keepParties = new Set(s.parties.map(party => party.id));
  const removeSchedule = new Set(removedSchedules);
  const fixEndpoints = row => {
    if (row.account !== '?' && !keepAccounts.has(row.account)) row.account = reassign && keepAccounts.has(reassign) ? reassign : '?';
    if (row.payer && !keepParties.has(row.payer)) row.payer = '';
  };
  for (const job of table(s, 'jobs')) {
    fixEndpoints(job);
    for (const terms of job.payHistory ?? []) fixEndpoints(terms);
    if (!s.tags.some(tag => tag.id === job.tag)) job.tag = classification(s, job.name + ' payout');
  }
  const affectedPlans = new Set();
  const deletedActivities = table(s, 'activities').filter(activity => removeSchedule.has(activity.plan));
  const deletedIds = new Set(deletedActivities.map(activity => activity.id));
  for (const activity of deletedActivities) {
    for (const prior of activity.receiptPlans ?? []) affectedPlans.add(prior);
    if (activity.coveredPlan) affectedPlans.add(activity.coveredPlan);
  }
  if (deletedIds.size) {
    s.occupations.activities = table(s, 'activities').filter(activity => !deletedIds.has(activity.id));
    s.links = s.links.flatMap(link => {
      const removed = (link.parts ?? []).filter(part => deletedIds.has(part.activity));
      if (!removed.length) return [link];
      const amount = BigInt(link.amount) - sum(removed.map(part => part.amount));
      if (!amount) return [];
      const remaining = {...link, amount: String(amount), parts: link.parts.filter(part => !deletedIds.has(part.activity)), full: false};
      delete remaining.settledAmount;
      return [remaining];
    });
  }
  for (const payout of [...table(s, 'payouts')]) {
    fixEndpoints(payout);
    if (removeSchedule.has(payout.id)) {
      for (const id of forgetPreviousPayout(s, payout.id)) affectedPlans.add(id);
      s.occupations.payouts = table(s, 'payouts').filter(item => item.id !== payout.id);
    } else if (removedAccounts.length || removedParties.length) affectedPlans.add(payout.id);
  }
  for (const id of affectedPlans) {
    const payout = payoutState(s, id);
    if (payout) syncPayout(s, payout);
  }
  refreshOccupationPayouts(s);
}

export function saveBonusRule(s, rule, id = uid()) {
  occupation(s, rule.job);
  const previous = byId(s, 'bonuses', id);
  const row = {...rule, id};
  if (previous) Object.assign(previous, row);
  else s.occupations.bonuses.push(row);
  return id;
}

function periodFor(kind, date) {
  if (kind === 'day') return {start: date, end: date};
  if (kind === 'week') {
    const start = plus(date, -((dayOfWeek(date) + 6) % 7));
    return {start, end: plus(start, 6)};
  }
  return {start: monthStart(date), end: monthEnd(date)};
}

export function bonusStatus(s, rule, date) {
  const job = occupation(s, rule.job);
  const period = periodFor(rule.period, date);
  const eligible = row => row.job === job.id && !row.planned && row.kind !== 'bonus'
    && row.workDate >= period.start && row.workDate <= period.end
    && (!rule.weekdays.length || rule.weekdays.includes(dayOfWeek(row.workDate)))
    && (!rule.dates.length || rule.dates.includes(row.workDate));
  const rows = table(s, 'activities').filter(eligible);
  const gross = sum(rows.map(row => row.gross));
  const netEarned = sum(rows.map(net));
  const measure = rule.metric === 'days' ? BigInt(new Set(rows.map(row => row.workDate)).size)
    : rule.metric === 'activities' ? BigInt(rows.length)
    : rule.metric === 'minutes' ? sum(rows.map(row => row.minutes ?? 0))
    : gross;
  const applicable = rule.tiers.filter(tier => measure >= BigInt(tier.threshold))
    .sort((a, b) => BigInt(a.threshold) < BigInt(b.threshold) ? -1 : 1);
  const selected = rule.stack ? applicable : applicable.slice(-1);
  let reward = sum(selected.map(tier => tier.percent
    ? ((rule.base === 'net' ? netEarned : gross) * BigInt(tier.reward) + 5000n) / 10000n
    : tier.reward));
  if (rule.cap && reward > BigInt(rule.cap)) reward = BigInt(rule.cap);
  const existing = table(s, 'activities').find(row => row.bonusRule === rule.id && row.bonusPeriod === period.start);
  return {period, measure, reward, existing, discrepancy: Boolean(existing && BigInt(existing.gross) !== reward)};
}

export function confirmBonus(s, ruleId, date, today, id = uid()) {
  const rule = byId(s, 'bonuses', ruleId);
  check(rule, 'This bonus rule is no longer available.');
  const status = bonusStatus(s, rule, date);
  check(status.reward > 0n && !status.existing && date <= today, 'This bonus must qualify and can be confirmed once per period.');
  const job = occupation(s, rule.job);
  const baseDate = minDate(today, status.period.end);
  const dueBase = plus(baseDate, rule.payoutLag);
  const scheduled = rule.withPay ? suggestedPayday(job, dueBase) : null;
  const result = saveActivity(s, {
    job: job.id, concept: rule.name, gross: String(status.reward), fees: '0', minutes: null,
    workDate: baseDate, dueDate: scheduled?.date ?? dueBase, event: null, covered: false, planned: false,
    kind: 'bonus', bonusRule: rule.id, bonusPeriod: status.period.start
  }, id);
  const activity = byId(s, 'activities', result);
  if (scheduled) {
    const previous = payoutState(s, activity.plan);
    const payout = payoutFor(s, job, scheduled.date, scheduled);
    activity.plan = payout.id;
    syncPayout(s, payout);
    if (previous !== payout) syncPayout(s, previous);
  }
  return result;
}

export function saveIncomeGoal(s, data, id = uid()) {
  const previous = byId(s, 'goals', id);
  const row = {...data, id};
  if (previous) Object.assign(previous, row);
  else s.occupations.goals.push(row);
  return id;
}

export function goalStatus(s, goal, date, occupationCosts = null) {
  const period = goal.period === 'custom' ? {start: goal.start, end: goal.end} : periodFor(goal.period, date);
  const includes = job => goal.jobs.includes(job);
  const earningTypeOK = row => (goal.includeBonus || row.kind !== 'bonus') && (goal.includeTips || row.kind !== 'tip');
  let progress = 0n;
  if (goal.measure === 'cash') {
    for (const payout of table(s, 'payouts').filter(payout => includes(payout.job))) {
      for (const receipt of allocatedByActivity(s, payout).events) {
        if (receipt.date < period.start || receipt.date > period.end) continue;
        const activity = byId(s, 'activities', receipt.activity);
        if (!activity || earningTypeOK(activity)) progress += receipt.amount;
      }
    }
  } else {
    const earned = table(s, 'activities').filter(row => !row.planned && includes(row.job)
      && row.workDate >= period.start && row.workDate <= minDate(period.end, date) && earningTypeOK(row));
    progress = sum(earned.map(row => goal.measure === 'net' ? net(row) : row.gross));
    if (goal.measure === 'net' && occupationCosts) progress -= occupationCosts(goal.jobs, period.start, minDate(period.end, date));
  }
  let eligible = 0;
  for (let day = maxDate(date, period.start); day <= period.end; day = plus(day, 1)) {
    if (goal.workdays.includes(dayOfWeek(day))) eligible++;
  }
  const remaining = clamp(BigInt(goal.target) - progress);
  const average = eligible > 0 ? (remaining + BigInt(eligible) - 1n) / BigInt(eligible) : null;
  return {period, progress, remaining, eligible, average};
}

function uniqueRows(rows) {
  return Array.isArray(rows) && new Set(rows.map(row => row.id)).size === rows.length
    && rows.every(row => typeof row.id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(row.id));
}

const validDays = values => Array.isArray(values) && new Set(values).size === values.length && !values.some(day => !DAYS.includes(day));

function validateRule(rule) {
  check(rule && MODES.includes(rule.mode) && dateOK(rule.anchor) && asMoney(rule.fixed) &&
    [rule.lag, rule.cutoff].every(n => Number.isInteger(n) && n >= 0 && n <= 366)
    && ['none', 'previous', 'next'].includes(rule.adjust) && Array.isArray(rule.holidays) && rule.holidays.every(dateOK), 'Invalid occupation payout calendar.');
  check(Array.isArray(rule.days) && rule.days.every(n => Number.isInteger(n) && n >= 1 && n <= 31)
    && (rule.mode !== 'monthly' || rule.days.length === 1)
    && (rule.mode !== 'twice' || rule.days.length === 2 && rule.days[0] < rule.days[1]), 'Select valid monthly paydays.');
  check(Array.isArray(rule.dates) && rule.dates.every(dateOK) && new Set(rule.dates).size === rule.dates.length
    && (rule.mode !== 'custom' || rule.dates.length > 0), 'Enter unique custom pay dates.');
  check(rule.overrides && Object.entries(rule.overrides).every(([code, date]) => /^\d{4}-\d{2}-\d{2}-[01]$/.test(code) && dateOK(date)), 'Invalid payday override.');
}

export function validateOccupations(s) {
  const state = s.occupations;
  check(state && typeof state.profileName === 'string'
    && ['jobs', 'activities', 'payouts', 'bonuses', 'goals'].every(name => uniqueRows(state[name])), 'Invalid occupations or profile records.');
  const accountOK = id => id === '?' || s.accounts.some(row => row.id === id);
  const partyOK = id => id === '' || s.parties.some(row => row.id === id);
  const jobIds = new Set(state.jobs.map(job => job.id));
  for (const job of state.jobs) {
    check(typeof job.name === 'string' && job.name.trim() && dateOK(job.start)
      && (!job.end || dateOK(job.end) && job.end >= job.start)
      && accountOK(job.account) && partyOK(job.payer) && validDays(job.workdays) && job.workdays.length
      && s.tags.some(row => row.id === job.tag) && Array.isArray(job.payHistory) && job.payHistory.length, 'Invalid occupation details.');
    validateRule(job.rule);
    let previous = '';
    for (const terms of job.payHistory) {
      check(dateOK(terms.effective) && terms.effective > previous && accountOK(terms.account) && partyOK(terms.payer) && (!terms.workdays || validDays(terms.workdays) && terms.workdays.length), 'Invalid occupation pay history.');
      validateRule(terms.rule);
      previous = terms.effective;
    }
  }
  const payouts = new Map(state.payouts.map(payout => [payout.id, payout]));
  for (const payout of state.payouts) {
    const schedule = s.schedules.find(row => row.id === payout.id);
    check(jobIds.has(payout.job) && dateOK(payout.date) && asMoney(payout.base) && accountOK(payout.account)
      && partyOK(payout.payer) && (!schedule || schedule.occupation === payout.job && schedule.type === 'In'), 'Invalid occupation payout.');
  }
  for (const row of state.activities) {
    const payout = payouts.get(row.plan);
    check(payout?.job === row.job && row.dueDate === payout.date && typeof row.concept === 'string' && row.concept.trim()
      && dateOK(row.workDate) && dateOK(row.dueDate) && ['work', 'tip', 'bonus'].includes(row.kind)
      && asMoney(row.gross) && BigInt(row.gross) > 0n && asMoney(row.fees) && BigInt(row.fees) <= BigInt(row.gross)
      && (row.minutes === null || Number.isSafeInteger(row.minutes) && row.minutes >= 0)
      && (!row.receiptPlans || Array.isArray(row.receiptPlans) && new Set(row.receiptPlans).size === row.receiptPlans.length
        && row.receiptPlans.every(id => id !== row.plan && payouts.get(id)?.job === row.job))
      && (!row.coveredPlan || payouts.get(row.coveredPlan)?.job === row.job && asMoney(row.coveredGross)), 'Invalid earnings activity.');
    check(!row.bonusRule || dateOK(row.bonusPeriod) && state.bonuses.some(rule => rule.id === row.bonusRule && rule.job === row.job), 'Invalid bonus award reference.');
  }
  for (const link of s.links.filter(link => link.parts)) {
    check(Array.isArray(link.parts) && new Set(link.parts.map(part => part.activity)).size === link.parts.length
      && link.parts.every(part => asMoney(part.amount) && BigInt(part.amount) > 0n
        && state.activities.some(row => row.id === part.activity && [row.plan, ...(row.receiptPlans ?? [])].some(id => occKey(id, 0) === link.key)))
      && sum(link.parts.map(part => part.amount)) <= BigInt(link.amount), 'Invalid payout component allocation.');
  }
  for (const rule of state.bonuses) {
    check(jobIds.has(rule.job) && typeof rule.name === 'string' && rule.name.trim() && ['day', 'week', 'month'].includes(rule.period)
      && ['gross', 'activities', 'days', 'minutes'].includes(rule.metric) && ['gross', 'net'].includes(rule.base)
      && validDays(rule.weekdays) && Array.isArray(rule.dates) && rule.dates.every(dateOK)
      && (!rule.cap || asMoney(rule.cap)) && Number.isInteger(rule.payoutLag) && rule.payoutLag >= 0 && rule.payoutLag <= 366
      && Array.isArray(rule.tiers) && rule.tiers.length && rule.tiers.every(tier => asMoney(tier.threshold) && asMoney(tier.reward) && BigInt(tier.reward) > 0n), 'Invalid bonus rule.');
  }
  for (const goal of state.goals) {
    check(typeof goal.name === 'string' && goal.name.trim() && Array.isArray(goal.jobs)
      && (goal.inactive || goal.jobs.length) && goal.jobs.every(id => jobIds.has(id))
      && asMoney(goal.target) && BigInt(goal.target) > 0n && ['gross', 'net', 'cash'].includes(goal.measure)
      && validDays(goal.workdays) && goal.workdays.length && ['day', 'week', 'month', 'custom'].includes(goal.period)
      && (goal.period !== 'custom' || dateOK(goal.start) && dateOK(goal.end) && goal.start <= goal.end), 'Invalid income goal.');
  }
}

export function payEventDetails(s, id) {
  return eventById(s, id);
}
