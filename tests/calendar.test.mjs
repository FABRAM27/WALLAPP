import test from 'node:test';
import assert from 'node:assert/strict';
import {readWindow, recurringDate, windowEnd} from '../app/calendar.js';
import {allocate, blank, occurrences, override, recurringSlots, scheduleSlot, summary, validate} from '../app/model.js';
import {backup, parseBackup} from '../app/store.js';

const day = '2027-01-03';
const cents = value => String(BigInt(value) * 100n);
const window = (value, unit = 'Days') => ({value, unit});

function ledger(opening = 0) {
  const s = blank();
  s.accounts.push({id: 'wallet', name: 'Wallet', kind: 'Cash', date: '2023-01-01', opening: cents(opening)});
  return s;
}

function addSchedule(s, {id = 'p' + s.schedules.length, value = 1000, date = day, type = 'Out', kind = 'plan', ...terms} = {}) {
  const direction = type === 'In' ? {from:'',to:'wallet'} : {from:'wallet',to:''};
  const term = {...direction, start:0, date, amount:cents(value), tag:s.tags[0].id, ...terms};
  s.schedules.push({id, type, kind, before:0, count:1, terms:[term]});
  return scheduleSlot(s, id, 0);
}

function pay(s, row, value, date = day) {
  const move = {id:'m' + s.moves.length, type:row.type, date, from:row.from, to:row.to, tag:row.tag, amount:cents(value)};
  s.moves.push(move);
  allocate(s, move, row, move.amount);
  return move;
}

test('I01 and I06 independently save 30-day and inclusive calendar anniversary windows', async () => {
  const s = ledger(500000);
  addSchedule(s, {value:100000, date:'2027-01-08'});
  addSchedule(s, {value:50000, date:'2027-01-23'});
  addSchedule(s, {value:200000, date:'2027-01-23', type:'In'});
  s.preferences.upcoming = window(7);
  let f = summary(s, day);
  assert.equal(f.upcomingTotal, 10000000n);
  assert.equal(f.real, 55000000n);
  s.preferences.upcoming = window(30);
  f = summary(s, day);
  assert.equal(f.upcomingTotal, 15000000n);
  assert.equal(f.real, 55000000n);
  s.preferences.forecast = {...s.preferences.forecast, value:7};
  f = summary(s, day);
  assert.equal(f.upcomingTotal, 15000000n);
  assert.equal(f.real, 40000000n);
  const saved = await backup(s);
  const restored = await parseBackup(new Blob([JSON.stringify(saved)]));
  assert.deepEqual(restored.ledger.preferences, s.preferences);
  assert.equal(summary(restored.ledger, day).real, 40000000n);
  assert.equal(windowEnd(day, window(1)), day);
  assert.equal(windowEnd(day, window(30)), '2027-02-01');
  assert.equal(windowEnd(day, window(1, 'Months')), '2027-02-03');
  assert.equal(windowEnd(day, window(1, 'Years')), '2028-01-03');
  assert.equal(windowEnd('2028-02-29', window(1, 'Years')), '2029-02-28');
  for (const value of ['', 0, -1, 1.1, '1e3', 36601]) assert.throws(() => readWindow(value, 'Days'));
  assert.throws(() => readWindow(3, 'Weeks'));
});

test('I01 and I02 use all qualifying rows and distinguish overdue and today', () => {
  const s = ledger(200000);
  addSchedule(s, {value:20000, date:day});
  const partial = addSchedule(s, {value:30000, date:'2027-02-01'});
  addSchedule(s, {value:40000, date:'2027-02-02'});
  addSchedule(s, {value:50000, date:'2027-02-03'});
  addSchedule(s, {value:15000, date:'2027-01-02'});
  assert.equal(summary(s, day).upcomingTotal, 5000000n);
  s.preferences.upcoming = window(1, 'Months');
  let f = summary(s, day);
  assert.equal(f.upcomingRows.length, 4);
  assert.equal(f.upcomingTotal, 14000000n);
  assert.equal(f.due[0].date, '2027-01-02');
  assert.equal(f.overdue, 1500000n);
  assert.equal(f.overdue + f.upcomingTotal, 15500000n);
  pay(s, partial, 10000);
  f = summary(s, day);
  assert.equal(f.upcomingTotal, 13000000n);
  assert.equal(f.current, 19000000n);
});

test('I03 recurrence conventions and original month/year anchors are independent of categories', () => {
  const days = (value, convention, additional = {}) => ({date:day, start:0, interval:window(value), convention, ...additional});
  const dateList = term => [0, 1, 2].map(index => recurringDate(term, index));
  assert.deepEqual(dateList(days(30, 'inclusive')), ['2027-01-03', '2027-02-01', '2027-03-02']);
  assert.deepEqual(dateList(days(30, 'elapsed')), ['2027-01-03', '2027-02-02', '2027-03-04']);
  assert.deepEqual(dateList(days(30, 'period-end', {anchorDate:day, anchorIndex:0})), ['2027-02-01', '2027-03-03', '2027-04-02']);
  assert.deepEqual(dateList(days(1, 'inclusive')), ['2027-01-03', '2027-01-04', '2027-01-05']);
  const s = ledger();
  for (const tag of s.tags.filter(tag => tag.major === 'Recurring Payments')) {
    const row = addSchedule(s, {kind:'bill', date:'2027-01-31', interval:window(1, 'Months'), tag:tag.id});
    assert.deepEqual(recurringSlots(s, row.id, '2027-01-01', '2027-03-31').map(item => item.date),
      ['2027-01-31', '2027-02-28', '2027-03-31']);
  }
  const leap = {date:'2028-02-29', start:0, interval:window(1, 'Years')};
  assert.equal(recurringDate(leap, 1), '2029-02-28');
  assert.equal(recurringDate(leap, 4), '2032-02-29');
  const y = addSchedule(s, {kind:'bill', interval:window(30, 'Years')});
  const end = windowEnd(day, window(30, 'Years'));
  assert.equal(end, '2057-01-03');
  assert.deepEqual(occurrences(s, day, end).filter(row => y.id === row.id && row.date <= end).map(row => row.date),
    [day, end]);
  validate(s);
});

test('I04 and I05 preserve paid and overridden occurrences across recurring term edits and pause', () => {
  const s = ledger(200000);
  const first = addSchedule(s, {kind:'bill', value:90000, date:'2027-01-31', interval:window(1, 'Months')});
  const series = s.schedules[0];
  const feb = scheduleSlot(s, first.id, 1);
  override(s, feb.key, {amount:cents(100000)});
  pay(s, scheduleSlot(s, first.id, 1), 30000, '2027-02-20');
  series.terms.push({...series.terms[0], start:2, date:'2027-03-31', anchorDate:'2027-01-31', anchorIndex:0,
    amount:cents(120000), stop:3, pause:'2027-04-01'});
  override(s, first.id + '/3', {amount:cents(15000)});
  assert.equal(scheduleSlot(s, first.id, 1).remaining, 7000000n);
  assert.equal(scheduleSlot(s, first.id, 2).amount, '12000000');
  assert.equal(scheduleSlot(s, first.id, 3).inactive, true);
  const f = summary(s, '2027-02-28');
  assert.equal(f.monthlyRecurring.settled, 3000000n);
  assert.equal(f.monthlyRecurring.unpaid, 7000000n);
  s.moves[0].void = true;
  s.links = [];
  assert.equal(scheduleSlot(s, first.id, 1).remaining, 10000000n);
  validate(s);
});

test('I03 and I04 keep a service period when its payment date is changed and the series is paused', () => {
  const s = ledger(200000);
  const first = addSchedule(s, {kind:'bill', date:'2027-02-01', anchorDate:day, anchorIndex:0,
    interval:window(30), convention:'period-end'});
  const early = first.id + '/1';
  const late = first.id + '/0';
  override(s, early, {date:'2027-02-10'});
  override(s, late, {date:'2027-02-20'});
  Object.assign(s.schedules[0].terms[0], {pause:'2027-02-15', pauseByDate:true, stop:1});
  const rows = recurringSlots(s, first.id, '2027-02-01', '2027-02-28');
  assert.deepEqual(rows.map(row => [row.date, row.periodStart, row.periodEnd, row.inactive ?? false]), [
    ['2027-02-10', '2027-02-02', '2027-03-03', false],
    ['2027-02-20', '2027-01-03', '2027-02-01', true],
  ]);
  assert.equal(rows[0].remaining, 100000n);
  assert.equal(rows[1].remaining, 0n);
  validate(s);
});

test('I06 and I07 reconcile all forecast settings, overdue, and each shortage', () => {
  const s = ledger(1000000);
  addSchedule(s, {value:100000, date:'2027-01-02'});
  addSchedule(s, {value:300000, date:'2027-01-07'});
  addSchedule(s, {value:500000, type:'In', date:'2027-01-22'});
  for (const [income, charges, expected] of [[true,true,1100000], [true,false,1400000], [false,true,600000], [false,false,900000]]) {
    Object.assign(s.preferences.forecast, {income, charges});
    const f = summary(s, day);
    assert.equal(f.real, BigInt(cents(expected)));
    assert.equal(f.points.at(-1).value, f.real);
    assert.equal(f.cashAfterCommitments, 60000000n);
    assert.equal(f.operationalPoints.at(-1).value, 110000000n);
    assert.equal(f.overdue, 10000000n);
  }
  const shortage = ledger(100000);
  const bill = addSchedule(shortage, {value:300000, date:'2027-01-07'});
  const firstPay = addSchedule(shortage, {value:500000, type:'In', date:'2027-01-22'});
  addSchedule(shortage, {value:400000, date:'2027-01-24'});
  const f = summary(shortage, day);
  assert.equal(f.short.date, '2027-01-07');
  assert.equal(f.short.value, -20000000n);
  assert.equal(f.shortages.length, 2);
  assert.equal(f.shortages[0].recovery, '2027-01-22');
  assert.deepEqual(f.shortages[0].items.map(row => row.key), [bill.key, firstPay.key]);
  assert.equal(f.shortages[1].recovery, null);
  assert.equal(f.real, -10000000n);
});

test('I07 and I15 daily series across 30 years reconcile without persisting occurrences', () => {
  const s = ledger(50);
  addSchedule(s, {kind:'bill', value:1, interval:window(1)});
  s.preferences.upcoming = window(30, 'Years');
  s.preferences.forecast = {...window(30, 'Years'), income:true, charges:true};
  const f = summary(s, day);
  const count = (Date.parse('2057-01-03') - Date.parse(day)) / 86400000 + 1;
  assert.equal(f.upcomingRows.length, count);
  assert.equal(f.upcomingTotal, BigInt(count) * 100n);
  assert.equal(f.real, BigInt(50 - count) * 100n);
  assert.equal(f.low.date, '2057-01-03');
  assert.equal(s.schedules.length, 1);
  assert.equal(s.overrides.length, 0);
});
