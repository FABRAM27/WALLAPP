import test from 'node:test';
import assert from 'node:assert/strict';
import {allocate, blank, plus, slotByKey, summary, uid, validate} from '../app/model.js';
import {addRefundLink, setSpendingParts} from '../app/reporting.js';
import {backup, parseBackup} from '../app/store.js';
import {addSpendingPlan, createProtection, dropProtection, evaluateSpendingPlan, fundingWarnings, reconcileProtectionReferences, saveBudget, saveEarmark, spendingCapacity, validateProtection} from '../app/protection.js';

const day = '2027-01-03';
const money = n => String(BigInt(n) * 100n);
const inCOP = n => n / 100n;

function ledger(cash, bank = 0) {
    const s = blank();
    s.protection = createProtection();
    s.accounts.push({id: 'cash', name: 'Cash', kind: 'Cash', date: day, opening: money(cash)});
    s.accounts.push({id: 'bank', name: 'Bank', kind: 'Account', date: day, opening: money(bank)});
    return s;
}

function movement(s, charge, details = {}) {
    const row = {id: uid(), date: day, type: 'Out', from: 'cash', to: '', amount: money(charge), tag: s.tags[0].id, ...details};
    s.moves.push(row);
    return row;
}

function plan(s, charge, date = day, details = {}) {
    const id = uid();
    const {type = 'Out', ...term} = details;
    s.schedules.push({id, kind: 'plan', type, count: 1, before: 0, terms: [{start: 0, date, amount: money(charge), from: 'cash', to: '', tag: s.tags.at(-1).id, ...term}]});
    return slotByKey(s, id + '/0');
}

function reserve(s, amount, properties = {}) {
    return saveEarmark(s, {name: 'Reserve', account: '', occurrence: '', budgetId: '', amount: money(amount), ...properties});
}

function groceries(s) {
    return s.tags.find(tag => tag.name === 'Groceries');
}

function budget(s, amount, properties = {}) {
    return saveBudget(s, {name: 'Groceries', amount: money(amount), start: '2027-01-01', end: '2027-01-31', account: '', protect: true, subId: groceries(s).subId, ...properties});
}

function setForecast(s, income, charges) {
    s.preferences = {...s.preferences, forecast: {value: 7, unit: 'Days', income, charges}};
}

test('Safe to Spend uses actual cash and every 30-day obligation independently from forecast switches', () => {
    const s = ledger(1_000_000);
    const overdue = plus(day, -1);
    plan(s, 100_000, overdue);
    plan(s, 300_000, plus(day, 5));
    const salary = plan(s, 500_000, plus(day, 6), {type: 'In', from: '', to: 'cash'});
    reserve(s, 150_000);
    for (const income of [true, false]) {
        for (const charges of [true, false]) {
            setForecast(s, income, charges);
            const result = spendingCapacity(s, day);
            assert.equal(inCOP(result.cashAfterCommitments), 600_000n);
            assert.equal(inCOP(result.safe), 450_000n);
        }
    }
    const receipt = movement(s, 500_000, {type: 'In', from: '', to: 'cash'});
    allocate(s, receipt, salary, receipt.amount, true);
    setForecast(s, true, true);
    assert.equal(inCOP(summary(s, day).real), 1_100_000n);
    assert.equal(inCOP(spendingCapacity(s, day).safe), 950_000n);
    validate(s);
});

test('early or partial settlement consumes only the matched rent reserve and preserves unrelated protection', () => {
    const s = ledger(500_000);
    const rent = plan(s, 200_000, plus(day, 1));
    reserve(s, 200_000, {name: 'Rent', account: 'cash', occurrence: rent.key});
    assert.equal(inCOP(spendingCapacity(s, day).safe), 300_000n);
    const half = movement(s, 50_000);
    allocate(s, half, rent, half.amount);
    const unpaid = spendingCapacity(s, day);
    assert.equal(inCOP(unpaid.earmarks[0].remaining), 150_000n);
    assert.equal(inCOP(unpaid.earmarks[0].covered), 150_000n);
    assert.equal(inCOP(unpaid.byAccount.get('cash').safe), 300_000n);
    const rest = movement(s, 150_000);
    allocate(s, rest, slotByKey(s, rent.key), rest.amount, true);
    reserve(s, 50_000, {name: 'Maintenance'});
    assert.equal(inCOP(spendingCapacity(s, day).safe), 250_000n);
    validate(s);
    validateProtection(s);
});

test('budget uses spending portions, same-period recoveries and pending commitments once', () => {
    const s = ledger(500_000);
    const groceriesTag = groceries(s);
    const other = s.tags.find(tag => tag.name === 'Salary');
    const purchase = movement(s, 50_000);
    setSpendingParts(s, purchase.id, [{tag: groceriesTag.id, amount: money(40_000)}, {tag: other.id, amount: money(10_000)}]);
    const refund = movement(s, 10_000, {type: 'In', from: '', to: 'cash'});
    addRefundLink(s, purchase.id, s.reporting.splits[0].parts[0].id, refund.id, refund.amount);
    const charge = plan(s, 20_000, plus(day, 1), {tag: groceriesTag.id});
    const allowance = budget(s, 100_000);
    reserve(s, 10_000, {name: 'Grocery cash', budgetId: allowance.id});
    const available = spendingCapacity(s, day);
    const groceriesBudget = available.budgets[0];
    assert.deepEqual([groceriesBudget.gross, groceriesBudget.recovered, groceriesBudget.spent, groceriesBudget.committed, groceriesBudget.uncommitted, groceriesBudget.overlap].map(inCOP), [40_000n, 10_000n, 30_000n, 20_000n, 50_000n, 10_000n]);
    assert.equal(inCOP(available.safe), 390_000n);
    const payment = movement(s, 20_000, {tag: groceriesTag.id});
    allocate(s, payment, charge, payment.amount, true);
    assert.equal(inCOP(spendingCapacity(s, day).safe), 390_000n);
    dropProtection(s, 'budgets', allowance.id);
    assert.equal(s.protection.earmarks[0].budgetId, '');
    assert.equal(inCOP(spendingCapacity(s, day).safe), 430_000n);
});

test('uncommitted grocery allowance stays protected before and after paying a bill and after backup', async () => {
    const s = ledger(500_000);
    const groceriesTag = groceries(s).id;
    movement(s, 30_000, {tag: groceriesTag});
    const bill = plan(s, 20_000, plus(day, 1), {tag: groceriesTag});
    budget(s, 100_000);
    const before = spendingCapacity(s, day);
    assert.equal(inCOP(before.current), 470_000n);
    assert.equal(inCOP(before.budgets[0].uncommitted), 50_000n);
    assert.equal(inCOP(before.safe), 400_000n);
    const actual = movement(s, 20_000, {tag: groceriesTag});
    allocate(s, actual, bill, actual.amount, true);
    const exported = await backup(s);
    const restored = await parseBackup(new Blob([JSON.stringify(exported)]));
    const after = spendingCapacity(restored.ledger, day);
    assert.equal(inCOP(after.current), 450_000n);
    assert.equal(inCOP(after.budgets[0].committed), 0n);
    assert.equal(inCOP(after.budgets[0].uncommitted), 50_000n);
    assert.equal(inCOP(after.safe), 400_000n);
});

test('funding transfer closes a projected account gap and posting moves owned funds only once', () => {
    const s = ledger(20_000, 180_000);
    const due = plus(day, 1);
    const charge = plan(s, 80_000, due);
    setForecast(s, false, false);
    const forecast = summary(s, day);
    assert.deepEqual(fundingWarnings(s, forecast), [{account: 'cash', date: due, deficit: 6_000_000n}]);
    assert.equal(inCOP(spendingCapacity(s, day).byAccount.get('cash').safe), 0n);
    const transfer = {id: uid(), type: 'Self', date: due, from: 'bank', to: 'cash', amount: money(60_000), concept: 'Fund Cash'};
    const trial = evaluateSpendingPlan(s, day, transfer);
    assert.equal(inCOP(trial.forecast.current), 200_000n);
    assert.equal(inCOP(trial.forecast.operationalPoints.find(row => row.date === due).accounts.cash), 0n);
    assert.equal(inCOP(trial.capacity.byAccount.get('cash').safe), 0n);
    assert.equal(s.schedules.length, 1);
    addSpendingPlan(s, day, transfer);
    addSpendingPlan(s, day, transfer);
    assert.equal(s.schedules.length, 2);
    const payment = movement(s, 60_000, {type: 'Self', date: due, from: 'bank', to: 'cash'});
    allocate(s, payment, slotByKey(s, transfer.id + '/0'), payment.amount, true);
    assert.deepEqual([summary(s, due).accounts.cash, summary(s, due).accounts.bank].map(inCOP), [80_000n, 120_000n]);
    const bill = movement(s, 80_000, {date: due});
    allocate(s, bill, charge, bill.amount, true);
    assert.equal(inCOP(summary(s, due).current), 120_000n);
    validate(s);
});

test('purchase simulation persists no draft until acceptance and keeps the same capacity after posting', () => {
    const s = ledger(250_000);
    plan(s, 100_000, plus(day, 1));
    setForecast(s, false, false);
    const draft = {id: uid(), type: 'Out', date: plus(day, 2), from: 'cash', amount: money(80_000), concept: 'Repair'};
    const copy = structuredClone(s);
    const testPurchase = evaluateSpendingPlan(s, day, draft);
    assert.deepEqual(s, copy);
    assert.equal(inCOP(spendingCapacity(s, day).safe), 150_000n);
    assert.equal(inCOP(testPurchase.capacity.safe), 70_000n);
    assert.equal(inCOP(testPurchase.forecast.real), 250_000n);
    addSpendingPlan(s, day, draft);
    addSpendingPlan(s, day, draft);
    assert.equal(s.schedules.length, 2);
    assert.equal(inCOP(summary(s, day).current), 250_000n);
    const paid = movement(s, 80_000, {date: draft.date});
    allocate(s, paid, slotByKey(s, draft.id + '/0'), paid.amount, true);
    assert.equal(inCOP(spendingCapacity(s, draft.date).safe), 70_000n);
    assert.equal(inCOP(summary(s, draft.date).current), 170_000n);
    validate(s);
});

test('removing a linked charge keeps the unspent earmark and permits later restoration', () => {
    const s = ledger(500_000);
    const charge = plan(s, 200_000, plus(day, 1));
    reserve(s, 200_000, {occurrence: charge.key});
    const partial = movement(s, 50_000);
    allocate(s, partial, charge, partial.amount);
    const original = structuredClone(s);
    s.schedules = [];
    s.links = [];
    reconcileProtectionReferences(s, original);
    assert.deepEqual(s.protection.earmarks.map(item => [item.occurrence, item.amount]), [['', money(150_000)]]);
    assert.equal(inCOP(spendingCapacity(s, day).safe), 300_000n);
    validateProtection(s);
});
