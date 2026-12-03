import test from 'node:test';
import assert from 'node:assert/strict';
import {blank, uid, balance} from '../app/model.js';
import {blankOccupations, saveOccupation} from '../app/occupations.js';
import {
  addRefundLink, calendarEvents, createReporting, earningsReport, monthReview, pruneReporting, reviewChanges,
  saveMonthReview, setSpendingParts, spendingComparison, spendingReport, unappliedRefund, unlinkRefund, validateReporting
} from '../app/reporting.js';

function fixture() {
  const s = blank();
  s.reporting = createReporting();
  s.occupations ??= blankOccupations();
  const id = saveOccupation(s, {
    name:'Delivery',start:'2027-01-01',end:'',account:'bank',payer:'',workdays:[1,2,3,4,5],
    rule:{mode:'manual',anchor:'2027-01-01',fixed:'0',lag:0,cutoff:0,adjust:'none',holidays:[],days:[],dates:[],overrides:{}}
  },'delivery');
  const job = s.occupations.jobs.find(row => row.id === id);
  const fuel = s.tags.find(t => t.name === 'Fuel');
  const groceries = s.tags.find(t => t.name === 'Groceries');
  const income = s.tags.find(t => t.name === 'Repayments received');
  s.accounts.push({id:'bank',name:'Bank',kind:'Account',opening:'20000000',date:'2027-01-01'});
  const expense = {id:'shop',type:'Out',from:'bank',to:'',amount:'10000000',date:'2027-03-08',tag:groceries.id};
  const refund = {id:'refund',type:'In',from:'',to:'bank',amount:'1000000',date:'2027-03-20',tag:income.id};
  s.moves.push(expense,refund);
  return {s,job,fuel,groceries,income,expense,refund};
}

test('N11, N12, N14: split spending, partial recovery and direct job costs preserve one cash debit and credit', () => {
  const {s,job,fuel,groceries,expense,refund} = fixture();
  setSpendingParts(s,expense.id,[
    {id:'fuel_part',tag:fuel.id,jobId:job.id,amount:'6000000'},
    {id:'personal_part',tag:groceries.id,jobId:'',amount:'4000000'}
  ]);
  const recorded = addRefundLink(s,expense.id,'fuel_part',refund.id,refund.amount);
  assert.equal(s.moves.length,2);
  assert.equal(balance(s,'bank','2027-03-31'),11000000n);
  const march = spendingReport(s,'2027-03-01','2027-03-31');
  assert.deepEqual([march.gross,march.recovered,march.net],[10000000n,1000000n,9000000n]);
  assert.equal(march.rows.find(row => row.recovered > 0n).move,refund.id);
  const net = earningsReport(s,'2027-03-01','2027-03-31',[{
    id:'worked',job:job.id,workDate:'2027-03-09',gross:16000000n,fees:0n,minutes:240,concept:'Shift'
  }]);
  assert.deepEqual([net.jobs[0].costs,net.jobs[0].net,net.jobs[0].perHour,net.unallocatedNet],[5000000n,11000000n,2750000n,4000000n]);
  assert.equal(unappliedRefund(s,refund.id),0n);
  assert.throws(() => addRefundLink(s,expense.id,'personal_part',refund.id,'1'),/unapplied/);
  assert.throws(() => setSpendingParts(s,expense.id,[{id:'fuel_part',tag:fuel.id,amount:'42'}]),/add up/);
  assert.equal(s.reporting.splits[0].parts.length,2);
  unlinkRefund(s,recorded.id);
  assert.equal(unappliedRefund(s,refund.id),1000000n);
  assert.equal(spendingReport(s,'2027-03-01','2027-03-31').net,10000000n);
  assert.equal(balance(s,'bank','2027-03-31'),11000000n);
});

test('I10 and N12: prior zero is unavailable and a later refund stays on its actual cash date', () => {
  const {s,expense,refund} = fixture();
  refund.date = '2027-04-02';
  addRefundLink(s,expense.id,'',refund.id,refund.amount);
  const march = {start:'2027-03-01',end:'2027-03-31'};
  const april = {start:'2027-04-01',end:'2027-04-30'};
  const february = {start:'2027-02-01',end:'2027-02-28'};
  const fromZero = spendingComparison(s,march,february);
  assert.equal(fromZero.current.net,10000000n);
  assert.equal(fromZero.percentage,null);
  assert.equal(fromZero.groups[0].percentage,null);
  assert.equal(fromZero.groups[0].currentRows[0].move,expense.id);
  const compare = spendingComparison(s,april,march);
  assert.equal(compare.current.gross,0n);
  assert.equal(compare.current.recovered,1000000n);
  assert.equal(compare.current.net,-1000000n);
  assert.equal(compare.difference,-11000000n);
  assert.equal(compare.percentage,-11000n);
  assert.equal(compare.categories[0].current,-1000000n);
  assert.equal(compare.groups[0].currentRows[0].move,refund.id);
  s.moves[1].void = true;
  assert.equal(spendingReport(s,april.start,april.end).net,0n);
  validateReporting(s);
});

test('N10 and N15: March work and April actual cash appear on separate dates; reviews flag source changes', () => {
  const {s,job,income,refund} = fixture();
  s.moves = [refund];
  refund.date = '2027-04-02';
  const work = {id:'work',job:job.id,workDate:'2027-03-31',gross:1000000n,fees:0n,minutes:null,concept:'Delivery',dueDate:refund.date,plan:'payout'};
  s.schedules.push({id:'payout',kind:'plan',type:'In',count:1,before:0,terms:[{
    start:0,date:refund.date,amount:refund.amount,tag:income.id,from:'',to:'bank'
  }]});
  s.links.push({id:uid(),move:refund.id,key:'payout/0',amount:refund.amount,full:true,settledAmount:refund.amount});
  const march = calendarEvents(s,'2027-03-01','2027-03-31',[work]);
  const april = calendarEvents(s,'2027-04-01','2027-04-30',[work]);
  assert.deepEqual(march.map(row => [row.kind,row.date,row.jobId]),[['Work activity','2027-03-31',job.id]]);
  assert.deepEqual(april.map(row => [row.kind,row.date,row.id]),[
    ['Actual transaction','2027-04-02',refund.id],['Expected payday','2027-04-02','payout/0']
  ]);
  assert.equal(earningsReport(s,'2027-03-01','2027-03-31',[work]).jobs[0].perHour,null);
  const review = saveMonthReview(s,'2027-03-01','2027-03-31','2027-04-05',[work]);
  assert.deepEqual(reviewChanges(review,monthReview(s,review.start,review.end,[work])),[]);
  assert.equal(review.figures.outstanding,'1000000');
  work.gross = 1200000n;
  assert.deepEqual(reviewChanges(review,monthReview(s,review.start,review.end,[work])),['earned']);
  assert.equal(s.moves.length,1);
});

test('Deleting a movement prunes dependent refund links and deleting a job retains classifications', () => {
  const {s,job,fuel,expense,refund} = fixture();
  setSpendingParts(s,expense.id,[{id:'fuel_part',tag:fuel.id,jobId:job.id,amount:expense.amount}]);
  addRefundLink(s,expense.id,'fuel_part',refund.id,refund.amount);
  s.occupations.jobs = [];
  pruneReporting(s,job.id);
  assert.equal(s.reporting.splits[0].parts[0].tag,fuel.id);
  assert.equal(s.reporting.splits[0].parts[0].jobId,'');
  s.moves = s.moves.filter(row=>row.id !== refund.id);
  pruneReporting(s);
  assert.equal(s.reporting.refunds.length,0);
  validateReporting(s);
});
