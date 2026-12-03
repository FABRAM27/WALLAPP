import assert from 'node:assert/strict';
import test from 'node:test';
import {blank, summary, uid, validate} from '../app/model.js';
import {recordRecovery, recover} from '../app/management.js';
import {backup, parseBackup} from '../app/store.js';
import {
  activityDetails, bonusStatus, confirmBonus, earnedRows, goalStatus, moveReceiptDetails, payCalendar,
  payTermsFor, payoutDetails, payoutReceipt, refreshOccupationPayouts, removeOccupationRecord, reschedulePayout, saveActivity, saveBonusRule,
  saveIncomeGoal, saveOccupation, suggestedPayday
} from '../app/occupations.js';

const today = '2027-01-04';
const COP = whole => String(BigInt(whole) * 100n);
function fixture(rule = {}, start = '2027-01-01') {
  const s = blank();
  const bank = uid();
  const wallet = uid();
  s.accounts.push(
    {id: bank, kind: 'Account', name: 'Bank', date: start, opening: '0'},
    {id: wallet, kind: 'Cash', name: 'Wallet', date: start, opening: '0'}
  );
  const job = saveOccupation(s, {
    name: 'Delivery', arrangement: 'platform', payer: '', account: bank, start, end: '',
    workdays: [1, 2, 3, 4, 5],
    rule: {
      mode: 'weekly', anchor: '2027-01-01', fixed: '0', split: false, days: [],
      lag: 0, cutoff: 0, adjust: 'none', holidays: [], dates: [], overrides: {}, ...rule
    }
  });
  return {s, job, bank, wallet};
}
function activity(s, job, amount, extra = {}) {
  const work = extra.workDate ?? today;
  const o = s.occupations.jobs.find(item => item.id === job);
  const event = suggestedPayday(o, work);
  const id = saveActivity(s, {
    job, concept: 'Payment', gross: COP(amount), fees: '0', minutes: null, kind: 'work', planned: false,
    workDate: work, dueDate: event.date, event: event.id, covered: false, ...extra
  });
  return s.occupations.activities.find(row => row.id === id);
}

test('N04: pending activity earns immediately, and changing its due date shifts only the pending receipt', () => {
  const {s, job} = fixture();
  const work = activity(s, job, 80_000);
  assert.equal(work.dueDate, '2027-01-08');
  assert.equal(activityDetails(s, work).remaining, 8_000_000n);
  assert.equal(summary(s, today).current, 0n);
  assert.equal(summary(s, today).real, 8_000_000n);
  assert.equal(earnedRows(s)[0].gross, 8_000_000n);
  reschedulePayout(s, work.plan, '2027-01-09', s.accounts[0].id);
  assert.equal(work.dueDate, '2027-01-09');
  assert.equal(suggestedPayday(s.occupations.jobs[0], today).date, '2027-01-08');
  assert.equal(summary(s, '2027-01-10').real, 0n);
  assert.equal(summary(s, '2027-01-10').current, 0n);
  validate(s);
});

test('I09 and N05: partial receipt matches one existing deposit once, with forecast switch and unlink behavior', () => {
  const {s, job, bank} = fixture();
  const work = activity(s, job, 80_000);
  const move = uid();
  s.moves.push({id: move, date: today, type: 'In', from: '', to: bank, tag: s.occupations.jobs[0].tag, amount: COP(30_000)});
  const match = {payout: work.plan, move, amount: COP(30_000)};
  payoutReceipt(s, match);
  payoutReceipt(s, match);
  assert.equal(s.links.length, 1);
  assert.equal(s.moves.length, 1);
  assert.equal(activityDetails(s, work).remaining, 5_000_000n);
  assert.equal(summary(s, today).current, 3_000_000n);
  assert.equal(summary(s, today).real, 8_000_000n);
  s.preferences.forecast.income = false;
  assert.equal(summary(s, today).real, 3_000_000n);
  s.links = [];
  assert.equal(summary(s, today).current, 3_000_000n);
  assert.equal(activityDetails(s, work).remaining, 8_000_000n);
  validate(s);
});

test('N05 and I14: one bank payout allocates multiple activities and restores after removing one component', () => {
  const {s, job, bank} = fixture();
  const work = activity(s, job, 40_000);
  const bonus = activity(s, job, 10_000, {concept: 'Bonus', kind: 'bonus'});
  assert.equal(work.plan, bonus.plan);
  const move = payoutReceipt(s, {payout: work.plan, amount: COP(50_000), today, date: today, account: bank});
  assert.equal(s.moves.length, 1);
  assert.equal(s.links.length, 1);
  assert.deepEqual(moveReceiptDetails(s, move).map(row => row.amount), [4_000_000n, 1_000_000n]);
  const before = structuredClone(s);
  removeOccupationRecord(s, 'activities', work.id);
  recordRecovery(s, before, 'Activity');
  assert.equal(s.moves.length, 1);
  assert.equal(s.links[0].amount, COP(10_000));
  assert.equal(activityDetails(s, bonus).remaining, 0n);
  assert.equal(summary(s, today).current, 5_000_000n);
  validate(s);
  recover(s, s.bin.at(-1).id);
  assert.equal(s.links[0].amount, COP(50_000));
  assert.equal(s.occupations.activities.length, 2);
  assert.equal(summary(s, today).current, 5_000_000n);
  validate(s);
});

test('N03: monthly salary stays one dated entitlement per payday with rounding residue and a single posting', () => {
  const {s, job, bank} = fixture({mode: 'twice', days: [15,31], fixed: '10000001', split: true});
  const events = payCalendar(s.occupations.jobs[0],today,'2027-02-01');
  assert.deepEqual(events.map(event => [event.date,event.amount]), [
    ['2027-01-15',5_000_000n],['2027-01-31',5_000_001n]
  ]);
  const work = activity(s, job, 10_000, {covered: true});
  assert.equal(work.plan, events[0].id);
  assert.equal(summary(s,today).real,10_000_001n);
  const move = payoutReceipt(s,{payout:events[0].id,amount:'5000000',today,date:today,account:bank});
  assert.equal(moveReceiptDetails(s,move)[0].amount,1_000_000n);
  assert.equal(summary(s,today).current,5_000_000n);
  assert.equal(summary(s,today).real,10_000_001n);
  validate(s);
});

test('N04 and N05: additional earnings after discount settlement generate an independent open remainder', () => {
  const {s, job, bank} = fixture();
  const work = activity(s, job, 80_000);
  payoutReceipt(s,{payout:work.plan,amount:COP(30_000),today,date:today,account:bank,full:true});
  assert.equal(activityDetails(s,work).remaining,0n);
  assert.equal(payoutDetails(s,work.plan).row.amount,COP(80_000));
  const newWork = activity(s,job,20_000,{workDate:'2027-01-05'});
  assert.notEqual(work.plan,newWork.plan);
  assert.equal(activityDetails(s,newWork).remaining,2_000_000n);
  assert.equal(summary(s,today).real,5_000_000n);
  validate(s);
});

test('N06 and N07: bonus becomes expected only on confirmation and goal types use their own dates', () => {
  const {s, job, wallet} = fixture();
  const work = activity(s, job, 80_000, {fees: COP(10_000), minutes: 240});
  const ruleId = saveBonusRule(s, {
    job, name: 'Daily incentive', period: 'day', metric: 'gross', tiers: [{threshold: COP(80_000), reward: '1250', percent: true}],
    weekdays: [1], dates: [], base: 'gross', cap: '', stack: false, payoutLag: 0, withPay: true
  });
  const rule = s.occupations.bonuses[0];
  const baseGoal = {jobs: [job], target: COP(100_000), period:'day', workdays:[1], includeTips:true, includeBonus:false};
  const gross = saveIncomeGoal(s,{...baseGoal,name:'Earned',measure:'gross'});
  const cash = saveIncomeGoal(s,{...baseGoal,name:'Received',measure:'cash'});
  assert.equal(bonusStatus(s,rule,today).reward,1_000_000n);
  assert.equal(summary(s,today).real,7_000_000n);
  const bonus = confirmBonus(s,ruleId,today,today);
  assert.equal(summary(s,today).real,8_000_000n);
  const awarded = s.occupations.activities.find(row => row.id === bonus);
  payoutReceipt(s,{payout:awarded.plan, activity:bonus, amount:COP(10_000),today,date:today,account:wallet});
  const goal = id => s.occupations.goals.find(row => row.id === id);
  assert.equal(goalStatus(s,goal(gross),today).progress,8_000_000n);
  assert.equal(goalStatus(s,goal(cash),today).progress,0n);
  assert.equal(summary(s,today).current,1_000_000n);
  work.gross = COP(60_000);
  assert.equal(bonusStatus(s,rule,today).discrepancy,true);
  assert.equal(summary(s,today).current,1_000_000n);
  validate(s);
});

test('I15: payout components, expected and actual dates, and profile survive backup and restore', async () => {
  const {s,job,bank} = fixture();
  s.occupations.profileName = 'Synthetic learner';
  const work = activity(s,job,80_000);
  payoutReceipt(s,{payout:work.plan,activity:work.id,amount:COP(30_000),today,date:today,account:bank});
  const raw = await backup(s);
  const restored = await parseBackup({text:async()=>JSON.stringify(raw)});
  assert.equal(restored.ledger.occupations.profileName,'Synthetic learner');
  assert.equal(restored.ledger.links[0].parts[0].activity,work.id);
  assert.equal(summary(restored.ledger,today).current,3_000_000n);
  assert.equal(summary(restored.ledger,today).real,8_000_000n);
  validate(restored.ledger);
});

test('I14: deleting the activity that owned partial cash does not reassign it to another activity in that payout', () => {
  const {s, job, bank} = fixture();
  const first = activity(s,job,40_000);
  const second = activity(s,job,10_000);
  payoutReceipt(s,{payout:first.plan,amount:COP(30_000),today,date:today,account:bank});
  assert.equal(activityDetails(s,first).paid,3_000_000n);
  assert.equal(activityDetails(s,second).paid,0n);
  removeOccupationRecord(s,'activities',first.id);
  assert.equal(activityDetails(s,second).paid,0n);
  assert.equal(activityDetails(s,second).remaining,1_000_000n);
  assert.equal(summary(s,today).current,3_000_000n);
  assert.equal(summary(s,today).real,4_000_000n);
  validate(s);
});

test('N03 and I14: a payday override enters the target window and a deleted salaried payday stays suppressed until recovery', () => {
  const {s, bank} = fixture({mode: 'monthly', days: [15], fixed: COP(80_000), overrides: {'2027-02-15-0':'2027-01-31'}});
  const calendar = payCalendar(s.occupations.jobs[0], '2027-01-30', '2027-02-01');
  assert.equal(calendar.length,1);
  assert.equal(calendar[0].date,'2027-01-31');
  payoutReceipt(s,{payout:calendar[0].id,amount:COP(30_000),today,date:today,account:bank});
  const previous = structuredClone(s);
  removeOccupationRecord(s,'payouts',calendar[0].id);
  recordRecovery(s,previous,'Fixed payout');
  assert.equal(summary(s,today).current,3_000_000n);
  assert.equal(summary(s,today).rows.some(row=>row.id===calendar[0].id),false);
  recover(s,s.bin.at(-1).id);
  assert.equal(summary(s,today).rows.find(row=>row.id===calendar[0].id).remaining,5_000_000n);
  assert.equal(summary(s,today).current,3_000_000n);
  validate(s);
});

test('N04 and I14: moving one partly-paid activity preserves its original cash allocation and sibling remainder', () => {
  const {s, job, bank} = fixture();
  const work = activity(s, job, 80_000);
  const other = activity(s, job, 40_000, {concept: 'Other work'});
  const oldPlan = work.plan;
  const move = payoutReceipt(s, {payout: oldPlan, amount: COP(30_000), today, date: today, account: bank});
  saveActivity(s, {...work, dueDate: '2027-01-09', event:null, timing:'custom'}, work.id);
  assert.equal(s.links[0].move, move);
  assert.equal(s.links[0].key, oldPlan + '/0');
  assert.deepEqual(s.links[0].parts,[{activity:work.id,amount:COP(30_000)}]);
  assert.equal(work.dueDate, '2027-01-09');
  assert.equal(other.dueDate, '2027-01-08');
  assert.equal(payoutDetails(s, oldPlan).row.remaining, 4_000_000n);
  assert.equal(payoutDetails(s, work.plan).row.remaining, 5_000_000n);
  assert.equal(activityDetails(s, work).paid, 3_000_000n);
  assert.equal(activityDetails(s, work).remaining, 5_000_000n);
  assert.equal(moveReceiptDetails(s, move)[0].activity.id, work.id);
  assert.equal(summary(s,today).current,3_000_000n);
  assert.equal(summary(s,today).real,12_000_000n);
  validate(s);
  const before = structuredClone(s);
  removeOccupationRecord(s,'activities',work.id);
  recordRecovery(s,before,'Moved activity');
  assert.equal(s.moves.length,1);
  assert.equal(s.links.length,0);
  assert.equal(payoutDetails(s,oldPlan).row.remaining,4_000_000n);
  validate(s);
  recover(s,s.bin.at(-1).id);
  assert.equal(payoutDetails(s,work.plan).row.remaining,5_000_000n);
  assert.equal(activityDetails(s,work).paid,3_000_000n);
  validate(s);
  s.links = s.links.filter(link => link.move !== move);
  refreshOccupationPayouts(s);
  assert.equal(payoutDetails(s,oldPlan).row.remaining,4_000_000n);
  assert.equal(payoutDetails(s,work.plan).row.remaining,8_000_000n);
  assert.equal(summary(s,today).current,3_000_000n);
  validate(s);
});

test('N03 and N04: moved covered earnings reserve only the originally unpaid share of salary', () => {
  const {s,job,bank} = fixture({mode:'monthly',days:[8],fixed:COP(100_000)});
  const work = activity(s,job,40_000,{covered:true,fees:COP(10_000)});
  const oldPlan = work.plan;
  payoutReceipt(s,{payout:oldPlan,activity:work.id,amount:COP(10_000),today,date:today,account:bank});
  saveActivity(s,{...work,dueDate:'2027-01-09',event:null,timing:'custom'},work.id);
  assert.equal(payoutDetails(s,oldPlan).row.remaining,6_000_000n);
  assert.equal(payoutDetails(s,work.plan).row.remaining,2_000_000n);
  assert.equal(activityDetails(s,work).paid,1_000_000n);
  assert.equal(summary(s,today).real,9_000_000n);
  validate(s);
});

test('N03 and N04: backdated hours and units select the rate terms effective on the work date', () => {
  const {s,job} = fixture({rate: COP(15_000), rateBasis:'hour'});
  const previous = s.occupations.jobs[0];
  saveOccupation(s,{...previous, effective:'2027-02-01', rule:{...previous.rule, rate:COP(3_500), rateBasis:'unit'}},job);
  assert.equal(payTermsFor(previous,'2027-01-31').rule.rate,COP(15_000));
  assert.equal(payTermsFor(previous,'2027-01-31').rule.rateBasis,'hour');
  assert.equal(payTermsFor(previous,'2027-02-01').rule.rate,COP(3_500));
  assert.equal(payTermsFor(previous,'2027-02-01').rule.rateBasis,'unit');
  validate(s);
});
