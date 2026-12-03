import {amount, check, dateOK, inputMoney, money, month, numberText, tag, uid} from './model.js';
import {
  addRefundLink, calendarEvents, earningsReport, monthBounds, monthReview, refundsAgainst, reviewChanges,
  saveMonthReview, setSpendingParts, spendingComparison, spendingPortions, unappliedRefund, unlinkRefund
} from './reporting.js';

const eventTypes = [
  'Work activity','Planned work','Expected payday','Recurring payment','Debt installment','Planned expense','Planned transfer','Actual transaction'
];
const reviewLabels = {
  unassigned:'Unassigned money', outstanding:'Outstanding income', overdue:'Overdue payments', spending:'Period spending',
  priorSpending:'Previous-period spending', earned:'Earnings on work dates'
};
const figureLabels = {
  undefined:'Unassigned money at close', outstanding:'Outstanding income at close', overdue:'Overdue payments at close',
  gross:'Gross spending', recovered:'Refunds received', net:'Net spending', previousNet:'Previous month net spending'
};

export function createReportingUI(ctx) {
  const {state,navigate,openForm,closeForm,save,done,field,select,checkbox,btn,panel,title,note,empty,total,esc,fullDate,pair} = ctx;
  const earnings = s => ctx.earnedRows?.(s) ?? [];
  const dateField = (name,key,value) => field(name,key,value,'date','required');
  const moneyField = (name,key,value='') => field(name,key,value,'text','required inputmode="decimal"');
  const rangeLabel = (start,end) => fullDate(start) + ' through ' + fullDate(end);
  const moveLink = (id,text='View movement') => btn(esc(text),'movement',id,'text');
  const stateForReport = (route,day) => ({
    current:route.reportStart ? {start:route.reportStart,end:route.reportEnd} : monthBounds(day),
    previous:route.priorStart ? {start:route.priorStart,end:route.priorEnd} : monthBounds(month(day,-1))
  });

  function toggle(label, mode, active) {
    return '<button type="button" data-action="report-mode" data-id="' + esc(mode) +
      '" aria-pressed="' + String(active === mode) + '">' + esc(label) + '</button>';
  }
  function reportTabs(mode) {
    return '<div class="tabs" aria-label="Report views">' + toggle('Spending comparison','spending',mode) +
      toggle('Net earnings','earnings',mode) + toggle('Month-end review','review',mode) + '</div>';
  }
  function basisPoints(value) {
    return value == null ? 'Unavailable' : numberText(value,false) + '%';
  }
  function reportRows(rows) {
    return rows.map(row => '<div class="row"><div class="grow"><strong>' + esc(row.sub + ' · ' + row.concept) +
      '</strong><small>' + fullDate(row.date) + (row.recovered ? ' · Refund received' : ' · Expense') +
      '</small></div><strong>' + money(row.net) + '</strong>' + moveLink(row.move) + '</div>').join('') || empty('No movements in this period.');
  }
  function comparison(s, current, previous) {
    const comparison = spendingComparison(s,current,previous);
    const detail = (name,g) => '<details><summary>' + esc(name) +
      ' · ' + money(g.current) + '</summary>' + total('Selected period',g.current) + total('Comparison period',g.previous) +
      total('Difference',g.difference) + '<p class="muted">Percentage change · ' + esc(basisPoints(g.percentage)) +
      '</p><h3>Selected-period movements</h3>' + reportRows(g.currentRows) + '<h3>Comparison-period movements</h3>' +
      reportRows(g.previousRows) + '</details>';
    const details = comparison.categories.map(g => detail(g.major + ' › ' + g.sub,g)).join('');
    const concepts = comparison.groups.map(g => detail(g.major + ' › ' + g.sub + ' · ' + g.concept,g)).join('');
    return panel('Spending comparison','Actual movement dates. Refunds use the date the cash was received.',
      '<div class="grid"><section><h3>Selected period</h3><small>' + rangeLabel(current.start,current.end) + '</small>' +
      total('Gross paid',comparison.current.gross) + total('Recovered',comparison.current.recovered) + total('Net cost',comparison.current.net) +
      '</section><section><h3>Comparison period</h3><small>' + rangeLabel(previous.start,previous.end) + '</small>' +
      total('Gross paid',comparison.previous.gross) + total('Recovered',comparison.previous.recovered) + total('Net cost',comparison.previous.net) +
      '</section></div>' + total('Difference in net cost',comparison.difference) +
      '<p class="muted">Percentage change · ' + esc(basisPoints(comparison.percentage)) + '</p>') +
      panel('Subcategories','Open a subcategory to inspect movements from both periods.',
        details || empty('Record an expense to start comparing spending.'),btn('Add movement','newMove','','text')) +
      panel('Typed concepts','Concepts are grouped within their subcategory.',concepts || empty('No spending concepts in these periods.'));
  }
  function earningsPage(s,current) {
    const calc = earningsReport(s,current.start,current.end,earnings(s));
    return panel('Net earnings by occupation',rangeLabel(current.start,current.end) + ' · Work dates for earnings · Actual dates for costs',
      calc.jobs.map(j => '<details><summary>' + esc(j.name) + ' · ' + money(j.net) + '</summary>' +
        total('Gross earned',j.gross) + total('Fees withheld',j.fees) + total('Direct costs after refunds',j.costs) +
        total('Net earned',j.net) + total('Cash received in this period',j.received) +
        (j.perHour == null ? '<p class="muted">Net per hour · unavailable without recorded work time.</p>' : total('Net per hour',j.perHour)) +
        '<h3>Work entries</h3>' + (j.earnings.map(row => '<div class="row"><span class="grow">' + esc(row.concept) +
          ' <small>' + fullDate(row.workDate) + '</small></span><strong>' + money(row.gross) + '</strong></div>').join('') || empty('No work entries in the selected period.')) +
        btn('Open occupation','report-job',j.id,'text') +
        '<h3>Posted cash receipts</h3>' + (j.receipts.map(r=>'<div class="row"><span class="grow">'+fullDate(r.date)+'</span><strong>'+
          money(r.amount)+'</strong>'+moveLink(r.move)+'</div>').join('') || empty('No payout receipts in the selected period.')) +
        '<h3>Attributed costs and refunds</h3>' + reportRows(j.costRows) + '</details>').join('') ||
      empty('Add an occupation and work activity to see net earnings.'),btn('Open Occupations','go','Occupations','text')) +
      panel('Costs without an occupation','Review these movements to allocate direct or shared costs.',
        total('Unallocated net costs',calc.unallocatedNet) + reportRows(calc.unallocated));
  }
  const reviewFigures = (figures) => Object.entries(figureLabels).map(([key,name]) => total(name,figures[key])).join('');
  function reviewPage(s,day,current) {
    const now = monthReview(s,current.start,current.end,earnings(s));
    const priorLabel = rangeLabel(now.previous.start,now.previous.end);
    const big = amount => amount < 0n ? -amount : amount;
    const changes = spendingComparison(s,current,now.previous).categories
      .filter(row=>row.difference !== 0n)
      .sort((a,b)=>big(a.difference) > big(b.difference) ? -1 : big(a.difference) < big(b.difference) ? 1 : a.sub.localeCompare(b.sub))
      .slice(0,5);
    const items = rows => rows.map(o => '<div class="row"><span class="grow">' + esc(tag(s,o.tag)?.name ?? 'Scheduled item') +
      '<small>' + fullDate(o.date) + '</small></span><strong>' + money(o.remaining) + '</strong>' +
      btn('View occurrence','occ',o.key,'text') + '</div>').join('') || empty('No open entries.');
    const snapshots = (s.reporting?.reviews ?? []).slice().reverse().map(r => {
      const samePeriod = r.start === current.start && r.end === current.end;
      const against = samePeriod ? now : monthReview(s,r.start,r.end,earnings(s));
      const changes = reviewChanges(r,against);
      return '<details><summary>Saved ' + fullDate(r.savedOn) + ' · ' + rangeLabel(r.start,r.end) +
        (changes.length ? ' · Corrections found' : '') + '</summary>' + reviewFigures(r.figures) +
        (changes.length ? note('Changed since this review · ' + changes.map(k => esc(reviewLabels[k])).join(', ')) +
          '<h3>Recalculated values</h3>' + reviewFigures(against.figures) : '<p class="muted">Source records match the saved review.</p>') +
        btn('Open this period','report-open-review',r.id,'text') + '</details>';
    }).join('');
    return panel('Month-end review',rangeLabel(current.start,current.end),reviewFigures(now.figures) +
      total('Net spending change from the previous month',now.actual.net - now.prior.net) +
      '<small>Comparison month · ' + priorLabel + '</small>' +
      (changes.length ? '<details><summary>Largest subcategory changes</summary>' +
        changes.map(row=>total(esc(row.sub),row.difference)).join('') +
        btn('Open comparison with previous month','report-review-comparison','','text') + '</details>' : '') +
      '<details><summary>Unassigned movements</summary>' + (now.unassigned.map(m => '<div class="row"><span class="grow">' +
        esc(tag(s,m.tag)?.name ?? 'Movement') + '<small>' + fullDate(m.date) + '</small></span><strong>' +
        money(m.amount) + '</strong>' + moveLink(m.id) + '</div>').join('') || empty('No movements awaiting an account.')) +
      '</details><details><summary>Outstanding income</summary>' + items(now.outstanding) +
      '</details><details><summary>Overdue payments</summary>' + items(now.overdue) +
      '</details><details><summary>Spending movements</summary>' + reportRows(now.actual.rows) + '</details>',
      btn('Save dated review','report-save-review','','primary')) +
      panel('Saved reviews','Original figures are kept with each dated review.',
        snapshots || empty('Save a dated review to compare later corrections.'));
  }
  function reportPage(route,s,day) {
    const {current,previous} = stateForReport(route,day);
    const mode = route.reportMode || 'spending';
    return title('Reports','Compare spending, earned income and monthly reviews.',btn('Change periods','report-period')) +
      reportTabs(mode) + (mode === 'earnings' ? earningsPage(s,current) : mode === 'review' ? reviewPage(s,day,current) : comparison(s,current,previous));
  }

  function calendarPage(route,s,day) {
    const period = route.calendarStart ? {start:route.calendarStart,end:route.calendarEnd} : monthBounds(day);
    const events = calendarEvents(s,period.start,period.end,earnings(s)).filter(e => !route.eventTypes || route.eventTypes.includes(e.kind));
    const size = 40, page = route.calendarPage ?? 0;
    const rows = events.slice(page*size,(page+1)*size).map(e => '<div class="row"><div class="grow"><strong>' +
      esc(e.name) + '</strong><small>' + fullDate(e.date) + ' · ' + esc(e.kind) +
      (e.canceled ? ' · Canceled' : e.remaining === 0n ? ' · Settled' : '') + '</small></div>' +
      '<div class="right"><strong>' + money(e.amount) + '</strong>' +
      (e.remaining != null && e.remaining !== e.amount && e.remaining > 0n ? '<small>Unpaid ' + money(e.remaining) + '</small>' : '') +
      '</div>' + btn('View source',e.action,e.sourceId ?? e.id,'text') + '</div>').join('');
    const pagination = events.length > size ? '<div class="actions">' +
      (page ? btn('Previous','report-calendar-page',String(page-1)) : '') +
      '<span>Page ' + (page+1) + ' of ' + Math.ceil(events.length/size) + '</span>' +
      ((page+1)*size < events.length ? btn('Next','report-calendar-page',String(page+1)) : '') + '</div>' : '';
    return title('Financial calendar',rangeLabel(period.start,period.end),btn('Dates and event types','report-period')) +
      panel('Calendar events',events.length + (events.length === 1 ? ' event' : ' events'),rows + pagination ||
        empty('No events match these dates and event types.'),btn('Add movement','newMove','','text'));
  }

  function spendingPart(s,part,index) {
    const categories = s.tags.filter(t => !t.archived || t.id === part.tag)
      .map(t => [t.id,t.major + ' › ' + t.sub + ' › ' + t.name]);
    const jobs = [['','No occupation'],...(s.occupations?.jobs ?? []).map(j => [j.id,j.name])];
    return '<fieldset id="report-portion-' + index + '"><legend>Part ' + (index+1) + '</legend>' +
      '<input type="hidden" name="part-id-'+index+'" value="'+esc(part.id)+'">' +
      moneyField('Amount · COP','part-value-'+index,part.amount ? inputMoney(part.amount) : '') +
      select('Classification','part-tag-'+index,categories,part.tag) + select('Work cost for','part-job-'+index,jobs,part.jobId) +
      checkbox('Remove this part','part-remove-'+index,false) + '</fieldset>';
  }
  function partForm(m) {
    const {s} = state();
    const parts = spendingPortions(s,m);
    const locked = refundsAgainst(s,m.id).some(row => row.part === '');
    openForm('Edit expense allocation',total('One posted debit',m.amount) +
      field('Correct recorded debit if needed · COP','correctedAmount','','text','inputmode="decimal"') +
      note('The parts must add up to this debit. You can assign their categories and occupations independently.') +
      '<div data-report-parts data-move="' + esc(m.id) + '">' + parts.map((p,i)=>spendingPart(s,p,i)).join('') + '</div>' +
      (locked ? note('Unlink the current refund before splitting this expense into several parts.') : btn('Add part','report-add-part',m.id)),
      async d => {
        const indices = Object.keys(d).filter(k=>k.startsWith('part-id-')).map(k=>k.slice('part-id-'.length));
        const result = indices.filter(i=>!d['part-remove-'+i]).map(i=>({
          id:d['part-id-'+i], amount:amount(d['part-value-'+i]),tag:d['part-tag-'+i],jobId:d['part-job-'+i]
        }));
        await save(data => {
          if (d.correctedAmount) data.moves.find(row=>row.id===m.id).amount = amount(d.correctedAmount);
          setSpendingParts(data,m.id,result);
        });
        done('Spending allocation saved.');
      },'Save allocation');
  }

  function refundForm(expense, credit, creating) {
    const {s,day} = state();
    const parts = spendingPortions(s,expense), refunds = refundsAgainst(s,expense.id);
    const remaining = p => BigInt(p.amount) - refunds.filter(r => r.part === p.id && !r.movement?.void).reduce((sum,r)=>sum+BigInt(r.amount),0n);
    const open = parts.filter(p => remaining(p) > 0n);
    check(open.length,'This purchase is fully recovered.');
    const credits = s.moves.filter(m => m.date >= expense.date && m.type === 'In' && !m.void && !m.unknownDate && unappliedRefund(s,m.id) > 0n);
    const first = credit ?? credits[0];
    if (!creating) check(first,'Record the refund receipt, or choose Record refund here to post it and link it together.');
    const accounts = [['?','Undefined · unassigned'],...s.accounts.filter(a=>!a.archived || a.id===expense.from).map(a=>[a.id,a.name])];
    const available = open.reduce((sum,p)=>sum+remaining(p),0n);
    const body = select('Original expense portion','part',open.map(p=>[p.id,(tag(s,p.tag)?.name ?? 'Expense')+' · '+money(remaining(p))+' unrecovered']),open[0].id) +
      (creating ? pair(dateField('Actual receipt date','date',day),select('Received in','account',accounts,expense.from)) :
        select('Existing incoming movement','credit',credits.map(m=>[m.id,fullDate(m.date)+' · '+(tag(s,m.tag)?.name ?? 'Incoming cash')+' · '+money(unappliedRefund(s,m.id))+' unapplied']),first.id)) +
      moneyField('Refund amount applied · COP','value') +
      (creating ? field('Total cash received if greater · COP','received','','text','inputmode="decimal"') : '') +
      total('Unrecovered across this purchase',available) +
      note(creating ? 'Any cash above the applied refund stays as unallocated income. The receipt is recorded once.' :
        'Linking the receipt preserves the posted cash and its actual date.');
    openForm(creating ? 'Record refund or reimbursement' : 'Link an existing refund',body,async d=>{
      const value = amount(d.value);
      await save(data => {
        let creditId = d.credit;
        if (creating) {
          check(dateOK(d.date) && d.date <= day,'Choose a receipt date through today.');
          const received = d.received ? amount(d.received) : value;
          check(BigInt(received) >= BigInt(value),'Cash received must cover the applied amount.');
          const classification = (data.subcategories ?? []).find(c=>c.major==='General' && c.name==='Income') ??
            data.subcategories.find(c=>c.major==='General');
          check(classification,'Create a general income subcategory before recording this receipt.');
          let refundTag = data.tags.find(t=>t.major==='General' && t.subId===classification.id && t.name==='Refund or reimbursement');
          if (!refundTag) {
            refundTag = {id:uid(),major:'General',subId:classification.id,sub:classification.name,name:'Refund or reimbursement',color:'#1d4ed8',archived:false};
            data.tags.push(refundTag);
          }
          creditId = uid();
          data.moves.push({id:creditId,type:'In',from:expense.to ?? '',to:d.account,tag:refundTag.id,date:d.date,amount:received,origin:'manual',void:false});
        }
        addRefundLink(data,expense.id,d.part,creditId,value);
      });
      done(creating ? 'Refund recorded.' : 'Refund linked.');
    },creating?'Record and link':'Link refund');
  }

  function movementPanel(m) {
    const {s} = state();
    if (m.unknownDate || m.cashEffect === 'opening' || m.type === 'Self') return '';
    if (m.type === 'Out') {
      const parts = spendingPortions(s,m), rows = refundsAgainst(s,m.id);
      const recovered = m.void ? 0n : rows.filter(r=>r.movement && !r.movement.void).reduce((n,r)=>n+BigInt(r.amount),0n);
      const hasParts = (s.reporting?.splits ?? []).some(p=>p.move===m.id);
      return '<details><summary>Spending allocation and refunds</summary>' +
        (hasParts ? parts.map(p=>total(esc((tag(s,p.tag)?.sub ?? '')+' · '+(tag(s,p.tag)?.name ?? 'Expense')+
          (p.jobId ? ' · '+(s.occupations?.jobs.find(j=>j.id===p.jobId)?.name ?? 'Occupation') : '')),p.amount)).join('') : '') +
        total('Gross purchase amount',m.amount) + total('Recovered to date',recovered) + total('Lifetime net cost',BigInt(m.amount)-recovered) +
        rows.map(r => '<div class="row"><span class="grow">' + money(r.amount) + '<small>' +
          (r.movement ? fullDate(r.movement.date) + (r.movement.void ? ' · Voided receipt' : '') : '') +
          '</small></span>' + moveLink(r.credit,'View refund receipt') + btn('Unlink refund','report-unlink',r.id,'text') + '</div>').join('') +
        (m.void ? '' : '<div class="tools">' + btn('Split or allocate costs','report-split',m.id) +
          btn('Record refund','report-refund-new',m.id) + btn('Link existing refund','report-refund-link',m.id) + '</div>') + '</details>';
    }
    const refunds = (s.reporting?.refunds ?? []).filter(r=>r.credit===m.id);
    return '<details><summary>Refund and reimbursement links</summary>' +
      refunds.map(r=>'<div class="row"><span>' + money(r.amount) + '</span>' + moveLink(r.expense,'View original purchase') +
        btn('Unlink refund','report-unlink',r.id,'text') + '</div>').join('') +
      (!m.void && unappliedRefund(s,m.id) > 0n ? btn('Link to a purchase','report-refund-credit',m.id,'text') : '') +
      '</details>';
  }

  async function dispatch(action,id) {
    const {s,day,route} = state();
    const movement = s.moves.find(m=>m.id===id);
    switch (action) {
      case 'report-mode':
        navigate({...route,reportMode:id},false);
        break;
      case 'report-period': {
        const isCalendar = route.page === 'Calendar';
        const p = stateForReport(route,day);
        const calendar = route.calendarStart ? {start:route.calendarStart,end:route.calendarEnd} : monthBounds(day);
        const primary = isCalendar ? calendar : p.current;
        const dates = pair(dateField('From','start',primary.start),dateField('Through','end',primary.end));
        const controls = isCalendar ? eventTypes.map((t,i)=>checkbox(esc(t),'event-'+i,!route.eventTypes || route.eventTypes.includes(t))).join('') :
          '<h3>Comparison period</h3>' + pair(dateField('From','priorStart',p.previous.start),dateField('Through','priorEnd',p.previous.end));
        openForm(isCalendar ? 'Calendar dates and event types' : 'Reporting periods',dates + controls,async d=>{
          check(dateOK(d.start) && dateOK(d.end) && d.start <= d.end,'Use valid dates in chronological order.');
          check(isCalendar || dateOK(d.priorStart) && dateOK(d.priorEnd) && d.priorStart <= d.priorEnd,'Use valid comparison dates in chronological order.');
          closeForm(true);
          if (isCalendar) navigate({...route,calendarStart:d.start,calendarEnd:d.end,calendarPage:0,eventTypes:eventTypes.filter((_,i)=>d['event-'+i])},false);
          else navigate({...route,reportStart:d.start,reportEnd:d.end,priorStart:d.priorStart,priorEnd:d.priorEnd},false);
        },'Apply');
        break;
      }
      case 'report-calendar-page':
        navigate({...route,calendarPage:Number(id)},false);
        break;
      case 'report-job':
        closeForm(true);
        (ctx.openOccupation ?? (job => navigate({page:'Occupations',id:job})))(id);
        break;
      case 'report-review-comparison': {
        const {current} = stateForReport(route,day);
        const prior = monthBounds(month(current.start,-1));
        navigate({...route,reportMode:'spending',priorStart:prior.start,priorEnd:prior.end});
        break;
      }
      case 'report-save-review': {
        const {current} = stateForReport(route,day);
        check(current.end <= day,'Choose an end date through today before saving a review.');
        openForm('Save month-end review',note('Save the figures and source records from ' +
          rangeLabel(current.start,current.end) + ' for comparison with future corrections.'),async ()=>{
          await save(data => saveMonthReview(data,current.start,current.end,day,earnings(data)));
          done('Month-end review saved.');
        },'Save review');
        break;
      }
      case 'report-open-review': {
        const review = s.reporting.reviews.find(r=>r.id===id);
        if (review) navigate({...route,reportStart:review.start,reportEnd:review.end,reportMode:'review'});
        break;
      }
      case 'report-split':
        check(movement && !movement.void,'Select a posted expense.');
        partForm(movement);
        break;
      case 'report-add-part': {
        const list = document.querySelector('[data-report-parts]');
        const index = list.children.length;
        list.insertAdjacentHTML('beforeend',spendingPart(s,{id:'',tag:movement.tag,jobId:''},index));
        list.lastElementChild.querySelector('input[type="text"]').focus();
        break;
      }
      case 'report-refund-new':
      case 'report-refund-link':
        check(movement?.type === 'Out' && !movement.void,'Select a posted expense.');
        refundForm(movement,null,action === 'report-refund-new');
        break;
      case 'report-refund-credit': {
        check(movement?.type === 'In' && !movement.void,'Select a posted refund receipt.');
        const expenses = s.moves.filter(m=>m.type==='Out' && !m.void && m.date<=movement.date && !m.unknownDate &&
          m.cashEffect!=='opening' && BigInt(m.amount)>refundsAgainst(s,m.id).filter(r=>!r.movement?.void).reduce((sum,r)=>sum+BigInt(r.amount),0n));
        check(expenses.length,'No posted expense with an unrecovered amount qualifies for this receipt.');
        openForm('Find the original purchase',select('Original purchase','expense',expenses.map(m=>
          [m.id,fullDate(m.date)+' · '+(tag(s,m.tag)?.name ?? 'Expense')+' · '+money(m.amount)]),expenses[0].id),async d=>{
          refundForm(expenses.find(m=>m.id===d.expense),movement,false);
        },'Continue');
        break;
      }
      case 'report-unlink':
        openForm('Unlink refund',note('The actual incoming cash stays in the ledger. The original expense becomes recoverable again.'),async ()=>{
          await save(data=>unlinkRefund(data,id));
          done('Refund link removed.');
        },'Unlink refund');
        break;
    }
  }

  return {
    render:route=>{
      const {s,day} = state();
      return route.page === 'Calendar' ? calendarPage(route,s,day) : reportPage(route,s,day);
    },
    movementPanel, dispatch
  };
}
