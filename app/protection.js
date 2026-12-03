import {check, dateOK, occurrences, plus, slotByKey, summary, tag, uid} from './model.js';
import {spendingRows} from './reporting.js';

const min = (a, b) => a < b ? a : b;
const max = (a, b) => a > b ? a : b;
const sum = (rows, read) => rows.reduce((total, row) => total + read(row), 0n);
const positive = value => typeof value === 'string' && /^[1-9]\d*$/.test(value);
const nonnegative = value => value === '0' || positive(value);
const owned = (s, id) => !id || s.accounts.some(account => account.id === id);
const protection = s => s.protection ?? createProtection();

export function createProtection() {
    return {budgets: [], earmarks: []};
}

export function validateProtection(s) {
    const {budgets, earmarks} = protection(s);
    check(Array.isArray(budgets) && Array.isArray(earmarks), 'Missing budgets or earmarks.');
    const ids = new Set();
    for (const item of [...budgets, ...earmarks]) {
        check(typeof item?.id === 'string' && /^[\w-]{1,100}$/.test(item.id) && !ids.has(item.id), 'Invalid or duplicate protection ID.');
        check(typeof item.name === 'string' && item.name.trim() && positive(item.amount) && typeof item.account === 'string' && owned(s, item.account), 'Enter a name, positive amount and valid holding account.');
        ids.add(item.id);
    }
    for (const budget of budgets) {
        check(dateOK(budget.start) && dateOK(budget.end) && budget.start <= budget.end, 'Choose a valid budget period.');
        check(s.subcategories.some(category => category.id === budget.subId) && typeof budget.protect === 'boolean', 'Choose a budget category and whether to protect its allowance.');
        check(!budget.protect || !budgets.some(other => other !== budget && other.protect && other.subId === budget.subId && other.start <= budget.end && other.end >= budget.start), 'Two protected budgets for one category cannot overlap. Adjust one period or turn off its protection.');
    }
    for (const earmark of earmarks) {
        check(typeof earmark.occurrence === 'string' && typeof earmark.budgetId === 'string', 'Invalid earmark links.');
        const occurrence = earmark.occurrence ? slotByKey(s, earmark.occurrence) : null;
        // A payoff or series revision may withdraw an installment while keeping its schedule.
        const scheduleId = earmark.occurrence?.split('/')[0];
        const retained = /^[-\w]+\/\d+$/.test(earmark.occurrence) && s.schedules.some(schedule => schedule.id === scheduleId && schedule.type === 'Out');
        check(!earmark.occurrence || occurrence?.type === 'Out' || retained, 'Link an outgoing payment to this earmark.');
        check(nonnegative(earmark.paidBaseline), 'Invalid starting payment amount for the earmark.');
        check(!earmark.budgetId || budgets.some(budget => budget.id === earmark.budgetId), 'The covered budget is missing.');
    }
}

function earmarkRemaining(s, record, occurrence = record.occurrence ? slotByKey(s, record.occurrence) : null) {
    const reserved = BigInt(record.amount);
    const applied = max(0n, (occurrence?.paid ?? 0n) - BigInt(record.paidBaseline));
    return max(0n, reserved - applied);
}

export function protectionDependencies(s, table, id) {
    const {budgets, earmarks} = protection(s);
    const moveLinks = new Set(table === 'moves' ? s.links.filter(link => link.move === id).map(link => link.key) : []);
    const budgetRows = budgets.filter(item => (table === 'accounts' && item.account === id) || (table === 'subcategories' && item.subId === id));
    const budgetIds = new Set(budgetRows.map(item => item.id));
    const earmarkRows = earmarks.filter(item => (table === 'accounts' && item.account === id) || (table === 'schedules' && item.occurrence.startsWith(id + '/')) || moveLinks.has(item.occurrence) || budgetIds.has(item.budgetId));
    return {budgets: budgetRows, earmarks: earmarkRows};
}

export function reconcileProtectionReferences(s, before, {reclass = '', reassign = ''} = {}) {
    if (!s.protection) return;
    const previous = protection(before);
    const categories = new Set(s.subcategories.map(category => category.id));
    for (const budget of s.protection.budgets) {
        if (!owned(s, budget.account)) budget.account = owned(s, reassign) ? reassign : '';
        if (!categories.has(budget.subId) && categories.has(reclass)) budget.subId = reclass;
    }
    s.protection.budgets = s.protection.budgets.filter(budget => categories.has(budget.subId));
    const budgetIds = new Set(s.protection.budgets.map(budget => budget.id));
    s.protection.earmarks = s.protection.earmarks.filter(earmark => {
        if (!owned(s, earmark.account)) earmark.account = owned(s, reassign) ? reassign : '';
        if (!budgetIds.has(earmark.budgetId)) earmark.budgetId = '';
        if (!earmark.occurrence || slotByKey(s, earmark.occurrence)) return true;
        const prior = previous.earmarks.find(item => item.id === earmark.id) ?? earmark;
        const remaining = earmarkRemaining(before, prior);
        if (!remaining) return false;
        earmark.occurrence = '';
        earmark.paidBaseline = '0';
        earmark.amount = String(remaining);
        return true;
    });
}

export function saveBudget(s, draft) {
    s.protection ??= createProtection();
    const budget = {...draft, id: draft.id || uid(), name: draft.name.trim()};
    const index = s.protection.budgets.findIndex(item => item.id === budget.id);
    if (index < 0) s.protection.budgets.push(budget);
    else s.protection.budgets[index] = budget;
    validateProtection(s);
    return budget;
}

export function saveEarmark(s, draft) {
    s.protection ??= createProtection();
    const index = s.protection.earmarks.findIndex(item => item.id === draft.id);
    const previous = s.protection.earmarks[index];
    const occurrence = draft.occurrence ? slotByKey(s, draft.occurrence) : null;
    const samePayment = previous?.occurrence === draft.occurrence;
    check(!draft.occurrence || occurrence?.type === 'Out' || samePayment, 'Select an outgoing payment.');
    const paidBaseline = samePayment ? previous.paidBaseline : String(occurrence?.paid ?? 0n);
    const earmark = {...draft, id: draft.id || uid(), name: draft.name.trim(), paidBaseline};
    if (index < 0) s.protection.earmarks.push(earmark);
    else s.protection.earmarks[index] = earmark;
    validateProtection(s);
    return earmark;
}

export function dropProtection(s, collection, id) {
    check(['budgets', 'earmarks'].includes(collection) && s.protection?.[collection].some(item => item.id === id), 'The protection record is no longer available.');
    s.protection[collection] = s.protection[collection].filter(item => item.id !== id);
    if (collection === 'budgets') {
        for (const earmark of s.protection.earmarks.filter(item => item.budgetId === id)) earmark.budgetId = '';
    }
}

export function spendingCapacity(s, day, forecast = summary(s, day)) {
    const records = protection(s);
    const through = plus(day, 29);
    const commitments = forecast.commitments ?? forecast.rows.filter(row => row.type === 'Out' && row.remaining > 0n && row.date <= through);
    const open = new Map(commitments.map(row => [row.key, row.remaining]));
    const byAccount = new Map();
    const account = id => {
        if (!byAccount.has(id)) byAccount.set(id, {current: forecast.accounts[id] ?? 0n, committed: 0n, extraProtection: 0n});
        return byAccount.get(id);
    };
    for (const id of Object.keys(forecast.accounts)) account(id);
    for (const row of commitments) account(row.from).committed += row.remaining;

    const earmarks = records.earmarks.map(record => {
        const row = record.occurrence ? slotByKey(s, record.occurrence) : null;
        const remaining = earmarkRemaining(s, record, row);
        const available = open.get(record.occurrence) ?? 0n;
        const covered = min(available, remaining);
        const extra = remaining - covered;
        if (record.occurrence) open.set(record.occurrence, available - covered);
        if (record.account) account(record.account).extraProtection += (row?.from === record.account ? extra : remaining);
        return {record, row, remaining, covered, extra};
    });

    const latest = records.budgets.reduce((end, budget) => budget.end > end ? budget.end : end, through);
    const budgetRows = latest > through ? occurrences(s, day, latest) : forecast.rows;
    const budgets = records.budgets.map(record => {
        const postedEnd = record.end < day ? record.end : day;
        const posted = postedEnd >= record.start ? spendingRows(s, record.start, postedEnd).filter(row => row.subId === record.subId) : [];
        const gross = sum(posted, row => row.gross);
        const recovered = sum(posted, row => row.recovered);
        const spent = gross - recovered;
        const relevant = budgetRows.filter(row => row.type === 'Out' && row.remaining > 0n && row.date >= record.start && row.date <= record.end && tag(s, row.tag)?.subId === record.subId);
        const committed = sum(relevant, row => row.remaining);
        const allowance = BigInt(record.amount) - max(0n, spent) - committed;
        const uncommitted = max(0n, allowance);
        const protectedAmount = record.protect && record.end >= day ? uncommitted : 0n;
        const overlap = min(protectedAmount, sum(earmarks.filter(item => item.record.budgetId === record.id), item => item.extra));
        const extra = protectedAmount - overlap;
        if (record.account) {
            const accountOverlap = min(protectedAmount, sum(earmarks.filter(item => item.record.budgetId === record.id && item.record.account === record.account), item => item.extra));
            account(record.account).extraProtection += protectedAmount - accountOverlap;
        }
        return {record, posted, gross, recovered, spent, relevant, committed, uncommitted, over: max(0n, -allowance), protectedAmount, overlap, extra};
    });

    const overdue = sum(commitments.filter(row => row.date < day), row => row.remaining);
    const upcoming = sum(commitments.filter(row => row.date >= day), row => row.remaining);
    const cashAfterCommitments = forecast.current - overdue - upcoming;
    const extraProtection = sum(earmarks, item => item.extra) + sum(budgets, item => item.extra);
    const signed = cashAfterCommitments - extraProtection;
    const safe = max(0n, signed);
    for (const funds of byAccount.values()) {
        funds.signed = funds.current - funds.committed - funds.extraProtection;
        funds.safe = min(safe, max(0n, funds.signed));
        funds.gap = max(0n, -funds.signed);
    }
    return {day, through, current: forecast.current, commitments, overdue, upcoming, cashAfterCommitments, extraProtection, signed, safe, gap: max(0n, -signed), byAccount, earmarks, budgets};
}

export function fundingWarnings(s, forecast) {
    const points = forecast.operationalPoints ?? forecast.points;
    return s.accounts.filter(account => !account.archived).flatMap(account => {
        const point = points.find(row => row.accounts[account.id] < 0n);
        return point ? [{account: account.id, date: point.date, deficit: -point.accounts[account.id]}] : [];
    });
}

function plannedTag(s, type, name) {
    const concept = type === 'Self' ? 'Own-account transfer' : name || 'Planned expense';
    const existing = s.tags.find(item => item.major === 'Planned' && item.name === concept);
    if (existing) return existing.id;
    let category = s.subcategories.find(item => item.major === 'Planned' && item.name === 'Expected');
    if (!category) {
        category = {id: uid(), major: 'Planned', name: 'Expected'};
        s.subcategories.push(category);
    }
    const item = {id: uid(), major: category.major, subId: category.id, sub: category.name, name: concept, color: '#1d4ed8', archived: false};
    s.tags.push(item);
    return item.id;
}

export function addSpendingPlan(s, day, draft) {
    const {id, type, date, amount, from, to = ''} = draft;
    const concept = String(draft.concept ?? '').trim();
    check(typeof id === 'string' && /^[\w-]{1,100}$/.test(id), 'Invalid planned transaction ID.');
    check(type === 'Out' || type === 'Self', 'Choose a purchase or funding transfer.');
    check(dateOK(date) && date >= day, 'Choose today or a future date.');
    check(positive(amount), 'Enter a positive amount.');
    check(from && s.accounts.some(account => account.id === from && !account.archived && account.date <= date), 'Choose an active paying account on the selected date.');
    check(type !== 'Self' || (to !== from && s.accounts.some(account => account.id === to && !account.archived && account.date <= date)), 'Choose a different active receiving account.');
    const existing = s.schedules.find(item => item.id === id);
    if (existing) {
        const term = existing.terms[0];
        check(existing.kind === 'plan' && existing.type === type && term.date === date && term.from === from && term.to === to && term.amount === amount && term.notes === concept, 'This plan was already saved with different details.');
        return existing.id;
    }
    const tagId = plannedTag(s, type, concept);
    s.schedules.push({id, kind: 'plan', type, count: 1, before: 0, terms: [{start: 0, date, from, to, amount, tag: tagId, notes: concept, autopay: false}]});
    return id;
}

export function evaluateSpendingPlan(s, day, draft) {
    const next = structuredClone(s);
    addSpendingPlan(next, day, draft);
    const forecast = summary(next, day);
    return {forecast, capacity: spendingCapacity(next, day, forecast)};
}
