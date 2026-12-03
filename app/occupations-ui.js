import {amount, check, dateOK, inputMoney, label, money, plus, uid} from './model.js';
import {
  activityDetails, bonusStatus, confirmBonus, goalStatus, moveReceiptDetails, occupation,
  occupationDependencies, payCalendar, payEventDetails, payTermsFor, payoutDetails, payoutReceipt,
  removeOccupationRecord, reschedulePayout, saveActivity, saveBonusRule, saveIncomeGoal,
  saveOccupation, suggestedPayday
} from './occupations.js';
import {spendingRows} from './reporting.js';

const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const workweek = [1, 2, 3, 4, 5];
const everyDay = [0, 1, 2, 3, 4, 5, 6];
const arrangements = [['employee', 'Employee'], ['daily', 'Daily-paid work'], ['piecework', 'Piecework'], ['platform', 'Platform work'], ['commission', 'Commission'], ['mixed', 'Mixed or other work']];
const paymentModes = [['manual', 'No scheduled payday'], ['daily', 'Every working day'], ['weekly', 'Weekly'], ['fortnightly', 'Every two weeks'], ['monthly', 'Monthly'], ['twice', 'Twice per calendar month'], ['custom', 'Specific dates']];
const bonusPeriods = [['day','Daily'], ['week','Weekly'], ['month','Monthly']];
const nilMoney = value => value.trim() ? amount(value, true) : '0';
const zeroSum = figures => figures.reduce((total, n) => total + BigInt(n), 0n);
const splitList = text => text.trim().split(/[\s,]+/).filter(Boolean);
const pick = (rows, id) => rows.find(row => row.id === id);
const idFromKey = key => key.split('/')[0];

export function makeOccupationsUI(ctx) {
  const {
    get, btn, field, select, checkbox, title, panel, total, pair, note, empty, esc, fullDate,
    openForm, closeForm, save, done, navigate, form, recordRecovery
  } = ctx;
  const state = () => get().s;
  const today = () => get().day;
  const tables = key => state().occupations[key];
  const date = (name, key, value, extra = '') => field(name, key, value, 'date', extra);
  const cash = (name, key, value = '') => field(name, key, value, 'text', 'inputmode="decimal"');
  const number = (name, key, value, min = 0, max = 366) => field(name, key, value, 'number', `min="${min}" max="${max}" step="1"`);
  const options = key => tables(key).map(row => [row.id, row.name]);
  const accountChoices = () => [['?', 'Undefined'], ...state().accounts.map(row => [row.id, row.name])];
  const partyChoices = () => [['', 'Unspecified'], ...state().parties.map(row => [row.id, row.name])];
  const jobName = id => pick(tables('jobs'), id)?.name ?? 'Occupation';
  const entryTools = id => btn('Add Activity', 'occWorkAdd', id, 'primary');
  const modelDates = (name, key, values) => field(name, key, values.join(' '), 'text', 'placeholder="2027-01-03 2027-01-15"');
  const workdays = (key, current, legend = 'Working days') => `<fieldset><legend>${legend}</legend><div class="tools">${dayNames.map((name, index) => checkbox(name, key + index, current.includes(index))).join('')}</div></fieldset>`;
  const readDays = (data, key) => everyDay.filter(n => Boolean(data[key + n]));
  const readDateList = value => {
    const dates = splitList(value);
    check(dates.every(dateOK) && new Set(dates).size === dates.length, 'Use distinct dates in YYYY-MM-DD format.');
    return dates;
  };

  function editProfile() {
    openForm('Personal profile', field('Your name (optional)', 'profile', state().occupations.profileName), async data => {
      await save(draft => { draft.occupations.profileName = data.profile.trim(); });
      done('Profile saved.');
    });
  }

  function readJob(data, old) {
    const first = Number(data.first);
    const second = Number(data.second);
    const days = data.mode === 'twice' ? [first, second] : data.mode === 'monthly' ? [first] : [];
    const overrides = Object.fromEntries(data.overrides.trim().split(/\s+/).filter(Boolean).map(value => {
      const [code, target] = value.split('=');
      check(/^\d{4}-\d{2}-\d{2}-[01]$/.test(code) && dateOK(target), 'Use YYYY-MM-DD-0=YYYY-MM-DD for each adjusted payday.');
      return [code, target];
    }));
    const job = {
      name: data.name, arrangement: data.arrangement, payer: data.payer, account: data.account,
      start: data.start, end: data.end, workdays: readDays(data, 'workday'), effective: data.effective || data.start,
      rule: {
        mode: data.mode, anchor: data.anchor || data.start, fixed: nilMoney(data.fixed), days,
        split: Boolean(data.split), lag: Number(data.lag), cutoff: Number(data.cutoff),
        adjust: data.adjust, holidays: readDateList(data.holidays), dates: readDateList(data.dates), overrides,
        rate: nilMoney(data.rate), rateBasis: data.rateBasis
      }
    };
    check(job.name.trim() && dateOK(job.start) && dateOK(job.effective) && (!job.end || dateOK(job.end) && job.end >= job.start), 'Enter a name and valid active dates.');
    check(job.workdays.length && BigInt(job.rule.fixed) >= 0n && BigInt(job.rule.rate) >= 0n, 'Select working days and nonnegative pay terms.');
    check(!days.length || days.every(day => day >= 1 && day <= 31) && (days.length === 1 || second > first), 'Enter distinct paydays in chronological order.');
    check(job.rule.mode !== 'custom' || job.rule.dates.length, 'Enter at least one custom payday.');
    if (job.rule.split) check(job.rule.mode === 'twice', 'Splitting a monthly amount requires two monthly paydays.');
    if (old) check(job.effective >= job.start, 'The effective date precedes the occupation start.');
    return job;
  }

  function jobForm(id) {
    const old = pick(tables('jobs'), id);
    const rule = old?.rule ?? {};
    const html = field('Occupation name', 'name', old?.name, 'text', 'required')
      + pair(select('Working arrangement', 'arrangement', arrangements, old?.arrangement ?? 'employee'), select('Payer', 'payer', partyChoices(), old?.payer ?? ''))
      + select('Receiving account', 'account', accountChoices(), old?.account ?? '?')
      + pair(date('Active from', 'start', old?.start ?? today(), 'required'), date('Active through (optional)', 'end', old?.end ?? ''))
      + (old ? date('New terms effective from', 'effective', today(), 'required') : '')
      + workdays('workday', old?.workdays ?? workweek)
      + select('Payout schedule', 'mode', paymentModes, rule.mode ?? 'manual')
      + pair(cash('Fixed amount in COP (optional)', 'fixed', rule.fixed && inputMoney(rule.fixed)), date('Weekly or fortnightly anchor', 'anchor', rule.anchor ?? today()))
      + pair(number('First monthly payday (31 for month end)', 'first', rule.days?.[0] ?? 1, 1, 31), number('Second monthly payday', 'second', rule.days?.[1] ?? 15, 1, 31))
      + checkbox('Split the fixed monthly amount between both dates', 'split', rule.split)
      + modelDates('Specific paydays for a custom calendar', 'dates', rule.dates ?? [])
      + pair(number('Cutoff lead (calendar days before payday)', 'cutoff', rule.cutoff ?? 0), number('Payout lag (calendar days)', 'lag', rule.lag ?? 0))
      + select('Non-working-day policy', 'adjust', [['none','Keep the stated date'], ['previous','Prior working day'], ['next','Next working day']], rule.adjust ?? 'none')
      + modelDates('Local non-working dates', 'holidays', rule.holidays ?? [])
      + field('Individual overrides (original payday and component number = adjusted date)', 'overrides', Object.entries(rule.overrides ?? {}).map(([a, b]) => a + '=' + b).join(' '), 'text', 'placeholder="2027-01-15-0=2027-01-18"')
      + pair(cash('Default rate in COP (optional)', 'rate', rule.rate && inputMoney(rule.rate)), select('Rate basis', 'rateBasis', [['hour','Per hour'], ['unit','Per unit']], rule.rateBasis ?? 'hour'))
      + '<div data-work-preview aria-live="polite"></div>';
    const preview = () => {
      const target = form.querySelector('[data-work-preview]');
      try {
        const job = readJob(Object.fromEntries(new FormData(form)), old);
        const events = payCalendar({...job, id: id || 'preview'}, job.effective, plus(job.effective, 380)).slice(0, 4);
        target.innerHTML = events.length ? note(events.map(event => esc(fullDate(event.date)) + ' · ' + money(event.amount)).join('<br>')) : note('No scheduled paydays in the preview.');
      } catch (error) {
        target.textContent = error.message;
      }
    };
    openForm(old ? 'Update occupation terms' : 'Add occupation', html, async data => {
      const job = readJob(data, old);
      let saved;
      await save(draft => { saved = saveOccupation(draft, job, old?.id); });
      done('Occupation saved.');
      navigate({page: 'Occupations', id: saved});
    }, 'Save occupation', preview);
    preview();
  }

  function activityData(data, old) {
    const job = occupation(state(), data.job);
    check(dateOK(data.workDate) && (data.workDate <= today() || data.planned), 'Mark a future work date as planned.');
    check(data.workDate >= job.start && (!job.end || data.workDate <= job.end), 'The work date must be within the occupation’s active dates.');
    const timing = data.timing === 'scheduled' ? suggestedPayday(job, data.workDate) : null;
    check(data.timing !== 'scheduled' || timing, 'There is no scheduled payday after that work date.');
    const dueDate = timing?.date ?? (data.timing === 'same' ? data.workDate : data.customDue);
    check(dateOK(dueDate), 'Choose an expected payout date.');
    const minutes = data.minutes === '' ? null : Number(data.minutes);
    check(minutes === null || Number.isSafeInteger(minutes) && minutes >= 0, 'Enter a whole number of minutes.');
    const units = data.units === '' ? null : Number(data.units);
    check(units === null || Number.isSafeInteger(units) && units >= 0, 'Enter a whole number of units.');
    const {rule} = payTermsFor(job, data.workDate);
    const rate = BigInt(rule.rate || '0');
    const rateAmount = rule.rateBasis === 'unit' ? rate * BigInt(units ?? 0) : (rate * BigInt(minutes ?? 0) + 30n) / 60n;
    const gross = data.gross.trim() ? amount(data.gross) : String(rateAmount);
    const fees = nilMoney(data.fees);
    check(BigInt(gross) > 0n && BigInt(fees) >= 0n && BigInt(fees) <= BigInt(gross) && data.concept.trim(), 'Enter a concept and a positive amount with valid withheld fees.');
    return {
      ...old,
      job: job.id, concept: data.concept, gross, fees, minutes, units, kind: data.kind,
      workDate: data.workDate, dueDate, event: timing?.id ?? null,
      planned: Boolean(data.planned), covered: Boolean(data.covered),
      timing: data.timing
    };
  }

  function activityForm(prefill, id) {
    const old = pick(tables('activities'), id);
    const selected = old?.job ?? prefill ?? tables('jobs')[0]?.id;
    if (!selected) { jobForm(); return; }
    const job = occupation(state(), selected);
    const recent = [...new Set(tables('activities').slice().reverse().map(row => row.concept))].slice(0, 12);
    const html = select('Occupation', 'job', options('jobs'), selected)
      + field('Concept', 'concept', old?.concept ?? 'Payment', 'text', 'required list="recent-work-concepts"')
      + '<datalist id="recent-work-concepts">' + recent.map(concept => `<option value="${esc(concept)}"></option>`).join('') + '</datalist>'
      + pair(cash('Gross earnings in COP', 'gross', old ? inputMoney(old.gross) : ''), date('Work date', 'workDate', old?.workDate ?? today(), 'required'))
      + pair(select('Earning type', 'kind', [['work','Pay'], ['tip','Tips'], ['bonus','Bonus']], old?.kind ?? 'work'), cash('Fees withheld in COP (optional)', 'fees', old ? inputMoney(old.fees) : ''))
      + '<details><summary>Hours, units and payout coverage</summary>'
      + pair(number('Whole minutes (optional)', 'minutes', old?.minutes ?? '', 0, 1000000), number('Units (optional)', 'units', old?.units ?? '', 0, 1000000))
      + checkbox('Include these earnings in the fixed payout already scheduled', 'covered', old?.covered) + '</details>'
      + checkbox('Save as planned work', 'planned', old?.planned)
      + '<div data-work-timing></div>' + date('Custom payout date', 'customDue', old?.dueDate ?? today())
      + (old ? '' : select('Has money been received?', 'receipt', [['pending','Awaiting payment'], ['full','Received in full'], ['partial','Partially received']], 'pending')
        + '<div data-work-received hidden>' + cash('Cash received in COP', 'received') + pair(date('Actual receipt date', 'receivedDate', today()), select('Receipt destination', 'account', accountChoices(), job.account)) + '</div>')
      + '<div data-work-preview aria-live="polite"></div>';
    let timingSelection = old?.timing ?? (suggestedPayday(job, old?.workDate ?? today()) ? 'scheduled' : 'same');
    const refresh = event => {
      const d = Object.fromEntries(new FormData(form));
      const chosen = occupation(state(), d.job);
      if (event?.target.name === 'timing') timingSelection = d.timing;
      const suggestion = dateOK(d.workDate) ? suggestedPayday(chosen, d.workDate) : null;
      if (!suggestion && timingSelection === 'scheduled') timingSelection = 'same';
      const timing = form.querySelector('[data-work-timing]');
      const list = [['same','Same day as activity'], ...(suggestion ? [['scheduled','Scheduled payday · ' + fullDate(suggestion.date)]] : []), ['custom','Choose another date']];
      if (!event || ['job','workDate'].includes(event.target.name)) timing.innerHTML = select('When is payment due?', 'timing', list, timingSelection);
      form.elements.customDue.closest('label').hidden = timingSelection !== 'custom';
      const received = form.querySelector('[data-work-received]');
      if (received) {
        received.hidden = d.receipt === 'pending';
        form.elements.received.closest('label').hidden = d.receipt !== 'partial';
        if (event?.target.name === 'job') form.elements.account.value = chosen.account;
        form.querySelector('[type=submit]').textContent = d.receipt === 'pending' ? 'Save activity' : 'Save and record receipt';
      }
      const target = form.querySelector('[data-work-preview]');
      try {
        const next = activityData(Object.fromEntries(new FormData(form)), old);
        const due = BigInt(next.gross) - BigInt(next.fees);
        const prior = old ? activityDetails(state(),old).paid : 0n;
        const cash = d.receipt === 'full' ? due : d.receipt === 'partial' && d.received ? BigInt(amount(d.received)) : 0n;
        target.innerHTML = note(esc(next.planned ? 'Planned earnings' : 'Earned') + ' ' + money(next.gross) + ' · Cash received now ' + money(cash)
          + (prior ? ' · Previously received ' + money(prior) : '') + ' · Outstanding ' + money(due - cash - prior)
          + ' · Expected ' + esc(fullDate(next.dueDate)) + ' · ' + esc(label(state(), d.account ?? chosen.account)));
      } catch (error) { target.textContent = error.message; }
    };
    openForm(old ? 'Update activity' : 'Add Activity', html, async data => {
      const row = activityData(data, old);
      const saved = old?.id ?? uid();
      const receipt = data.receipt && data.receipt !== 'pending';
      await save(draft => {
        saveActivity(draft, row, saved);
        if (receipt) {
          check(!row.planned, 'Confirm that the work occurred before recording its receipt.');
          const activity = pick(draft.occupations.activities, saved);
          const net = BigInt(activity.gross) - BigInt(activity.fees);
          const received = data.receipt === 'full' ? String(net) : amount(data.received);
          check(BigInt(received) <= net && BigInt(received) > 0n, 'The cash received must be within these earnings.');
          payoutReceipt(draft, {payout: activity.plan, activity: saved, amount: received, today: today(), date: data.receivedDate, account: data.account});
        }
      });
      done(receipt ? 'Activity and receipt saved.' : 'Activity saved.');
    }, 'Save activity', refresh);
    refresh();
  }

  function activityRow(activity, details = activityDetails(state(), activity)) {
    const last = details.events.map(event => fullDate(event.date) + ' ' + money(event.amount)).join(', ');
    const status = activity.planned ? 'Planned work' : details.remaining === 0n ? 'Settled' : details.paid ? 'Partially received' : 'Awaiting payment';
    return `<div class="row"><div class="grow"><strong>${esc(activity.concept)}</strong><small>${esc(jobName(activity.job))} · Worked ${esc(fullDate(activity.workDate))} · Expected ${esc(fullDate(activity.dueDate))}</small><small>${esc(status)}${last ? ' · Received ' + esc(last) : ''}</small></div><div class="right"><strong>${money(activity.gross)}</strong><small>${money(details.remaining)} unpaid</small></div>${btn('Details','occWorkActivity',activity.id,'text')}</div>`;
  }

  function activityDialog(id) {
    const row = pick(tables('activities'), id);
    check(row, 'This activity is no longer available.');
    const details = activityDetails(state(), row);
    openForm(row.concept, activityRow(row, details) + total('Fees withheld', row.fees) + total('Cash allocated', details.paid)
      + (row.planned ? note('Mark this activity as earned after the work occurs.') : '')
      + `<div class="actions">${btn('Edit activity','occWorkEditActivity',id)}${btn('Open payout','occWorkPayout',row.plan,'text')}${btn('Delete activity','occWorkDelete','activities/' + id,'danger')}</div>`
      + details.events.map(item => btn('Open receipt · ' + money(item.amount), 'movement', item.move, 'text')).join(''), null);
  }

  function rowForEvent(event, job) {
    return `<div class="row"><div class="grow"><strong>${esc(job.name)}</strong><small>${esc(fullDate(event.date))} · ${event.date < today() ? 'Missed payday' : 'Expected payday'}</small></div><strong>${money(event.amount)}</strong>${btn('Details','occWorkPayout',event.id,'text')}</div>`;
  }

  function payoutDialog(id) {
    const payout = payoutDetails(state(), id);
    const event = payout ? null : payEventDetails(state(), id);
    if (!payout && !event) { closeForm(true); return; }
    const job = event?.job ?? occupation(state(), payout.payout.job);
    if (payout && !payout.row) {
      if (payout.payout.canceled) {
        openForm('Canceled payout', note('Restore the deletion in Data & Settings to reopen this scheduled payout.'), null);
      } else {
        openForm('Planned work payout', note('Confirm the listed work before recording a receipt.')
          + tables('activities').filter(row => row.plan === id).map(activity => activityRow(activity)).join(''), null);
      }
      return;
    }
    const remaining = payout?.row?.remaining ?? event.event.amount;
    const row = payout?.row;
    const expected = row?.amount ?? remaining;
    const date = row?.date ?? event.event.date;
    const receipts = [...new Set(payout?.receipt.events.map(item => item.move) ?? [])];
    const tools = remaining ? btn('Record receipt','occWorkReceipt',id,'primary') + btn('Match deposit','occWorkMatch',id)
      + btn('Reschedule payout','occWorkReschedule',id) : '';
    openForm(job.name + ' payout', `<p>${esc(fullDate(date))} · ${esc(label(state(), row?.to ?? event.event.account))}</p>`
      + total('Gross earnings or salary', payout?.gross ?? expected) + total('Withheld fees', payout?.fees ?? 0n)
      + (payout?.carried ? total('Cash collected for these activities in earlier payouts', payout.carried) : '')
      + total('Expected net deposit', expected) + total('Cash collected in this payout', payout?.receipt.total ?? 0n) + total('Outstanding', remaining)
      + (row && row.remaining === 0n && BigInt(expected) !== payout.receipt.total
        ? total('Final settlement adjustment', payout.receipt.total - BigInt(expected)) : '')
      + (`<div class="actions">${tools}${payout ? btn('Delete payout','occWorkDelete','payouts/' + id,'danger') : ''}</div>`)
      + (payout?.items.map(item => activityRow(item)).join('') ?? '')
      + receipts.map(move => {
        const paid = state().moves.find(item => item.id === move);
        return `<div class="row"><span class="grow">${esc(fullDate(paid.date))} · ${money(paid.amount)}</span>${btn('Open receipt','movement',move,'text')}${btn('Unlink receipt','occWorkUnlink',id + '/' + move,'text')}</div>`;
      }).join(''), null);
  }

  function receiptForm(id, linking) {
    const detail = payoutDetails(state(), id);
    const future = detail ? null : payEventDetails(state(), id);
    check(detail?.row || future, 'This payout is unavailable.');
    const due = detail?.row?.remaining ?? future.event.amount;
    const account = detail?.payout?.account ?? future.event.account;
    const candidates = state().moves.filter(move => move.type === 'In' && !move.void && move.cashEffect !== 'opening'
      && (account === '?' || move.to === account)
      && BigInt(move.amount) > zeroSum(state().links.filter(link => link.move === move.id).map(link => link.amount)));
    const html = total('Still expected', due) + (linking
      ? select('Existing deposit', 'move', candidates.length ? candidates.map(move => [move.id, fullDate(move.date) + ' · ' + label(state(), move.to) + ' · ' + money(move.amount)]) : [['','No unallocated deposits']], candidates[0]?.id)
      : pair(date('Actual receipt date','date',today(),'required'), select('Receiving account','account',accountChoices(),account)))
      + cash('Amount to apply in COP', 'receiptAmount', inputMoney(due))
      + checkbox('Settle in full at the actual amount', 'full', false)
      + note(linking ? 'The existing deposit stays in the account. Matching applies only its unused amount.' : 'Cash changes on the actual receipt date.');
    openForm(linking ? 'Match deposit' : 'Record receipt', html, async data => {
      if (linking) check(data.move, 'Choose an incoming deposit first.');
      const receipt = amount(data.receiptAmount);
      await save(draft => {
        payoutReceipt(draft, {payout: id, move: data.move, account: data.account, date: data.date, today: today(), amount: receipt, full: data.full});
      });
      done(linking ? 'Deposit matched.' : 'Receipt recorded.');
      payoutDialog(id);
    }, linking ? 'Confirm match' : 'Record receipt');
  }

  function rescheduleForm(id) {
    const detail = payoutDetails(state(), id);
    const event = detail ? null : payEventDetails(state(), id);
    if (!detail && !event) return;
    openForm('Reschedule unpaid payout', date('Expected receipt date', 'date', detail?.payout.date ?? event.event.date)
      + select('Receiving account', 'account', accountChoices(), detail?.payout.account ?? event.event.account), async data => {
      await save(draft => reschedulePayout(draft, id, data.date, data.account));
      done('Payout rescheduled.');
      payoutDialog(id);
    });
  }

  function unlinkForm(id, move) {
    const record = state().moves.find(item => item.id === move);
    openForm('Unlink receipt', total('Posted deposit', record.amount)
      + note('This releases the allocation and reopens the payout. The deposit remains in the ledger. To reverse the cash, edit the actual movement.'), async () => {
      await save(draft => { draft.links = draft.links.filter(link => link.move !== move || link.key !== id + '/0'); });
      done('Payout allocation removed.');
      payoutDialog(id);
    }, 'Unlink receipt');
  }

  function deleteForm(kind, id) {
    const dependencies = occupationDependencies(state(), kind, id);
    const receipts = state().moves.filter(move => dependencies.receipts.includes(move.id));
    const amount = dependencies.payouts.reduce((n, payout) => n + (payoutDetails(state(), payout.id)?.row?.remaining ?? 0n), 0n);
    const description = {jobs:'occupation', activities:'activity', bonuses:'bonus rule and its awards', goals:'goal', payouts:'payout'}[kind];
    openForm('Delete ' + description, note('Deleted records and connections can be recovered together in Data & Settings.')
      + total('Unpaid amount in the affected payouts', amount)
      + `<p>${dependencies.items.length} earnings records · ${dependencies.payouts.length} payouts · ${receipts.length} posted deposits</p>`
      + receipts.map(move => `<p>${esc(fullDate(move.date))} · ${money(move.amount)} · ${esc(label(state(), move.to))}</p>`).join('')
      + (receipts.length ? checkbox('Delete the listed deposits in full, including their allocations to other payouts', 'removeCash', false) : ''),
      async data => {
        await save(draft => {
          const previous = structuredClone(draft);
          removeOccupationRecord(draft, kind, id);
          if (data.removeCash) {
            draft.moves = draft.moves.filter(move => !dependencies.receipts.includes(move.id));
            draft.links = draft.links.filter(link => !dependencies.receipts.includes(link.move));
          }
          if (recordRecovery) recordRecovery(draft, previous, description);
        });
        done('Deletion saved.');
        if (kind === 'jobs') navigate({page:'Occupations'});
      }, 'Delete ' + description);
  }

  function bonusForm(jobId, id) {
    const old = pick(tables('bonuses'), id);
    const html = select('Occupation', 'job', options('jobs'), old?.job ?? jobId)
      + field('Rule name', 'name', old?.name ?? 'Bonus', 'text','required')
      + pair(select('Measurement period','period',bonusPeriods,old?.period ?? 'day'),select('Qualifying metric','metric',[['gross','Gross COP'],['activities','Activities'],['days','Days worked'],['minutes','Working minutes']],old?.metric ?? 'gross'))
      + field('Reward tiers (threshold = COP amount or percentage)', 'tiers', old?.tiers.map(tier => (old.metric === 'gross' ? inputMoney(tier.threshold) : tier.threshold) + '=' + (tier.percent ? (Number(tier.reward) / 100).toString().replace('.', ',') + '%' : inputMoney(tier.reward))).join(' ') ?? '', 'text', 'placeholder="80000=10000 120000=15%" required')
      + workdays('bonusDay', old?.weekdays ?? [], 'Eligible weekdays (all if none selected)')
      + modelDates('Specific eligible dates (optional)', 'dates', old?.dates ?? [])
      + checkbox('Stack qualifying tiers', 'stack', old?.stack)
      + select('Percentage base','base',[['gross','Qualifying gross earnings'],['net','Qualifying earnings after withheld fees']],old?.base ?? 'gross')
      + pair(cash('Maximum award per period (optional)', 'cap', old?.cap ? inputMoney(old.cap) : ''), number('Days until payout','lag',old?.payoutLag ?? 0))
      + checkbox('Include confirmed bonus in the next scheduled payday','withPay',old?.withPay);
    openForm(old ? 'Update bonus rule' : 'Add bonus rule', html, async data => {
      const tiers = data.tiers.trim().split(/\s+/).map(value => {
        const [threshold, reward] = value.split('=');
        check(threshold && reward, 'Each tier needs a threshold and reward.');
        const percent = reward.endsWith('%');
        const input = percent ? reward.slice(0, -1) : reward;
        const target = data.metric === 'gross' ? amount(threshold) : threshold;
        check(/^\d+$/.test(target), 'Enter a whole qualifying count.');
        return {threshold: target, reward: amount(input), percent};
      });
      check(new Set(tiers.map(tier => BigInt(tier.threshold))).size === tiers.length, 'Each tier must have a distinct threshold.');
      await save(draft => saveBonusRule(draft, {
        job: data.job, name: data.name.trim(), period: data.period, metric: data.metric, tiers,
        weekdays: readDays(data,'bonusDay'), dates: readDateList(data.dates), base: data.base,
        cap: data.cap.trim() ? amount(data.cap) : '', stack: Boolean(data.stack), payoutLag: Number(data.lag), withPay: Boolean(data.withPay)
      }, id || undefined));
      done('Bonus rule saved.');
    });
  }

  function bonusDialog(id) {
    const rule = pick(tables('bonuses'), id);
    if (!rule) return;
    const showDate = date('Date in the qualifying period','measureDate',today(),'required max="' + today() + '"');
    const body = () => {
      const day = form.elements.measureDate.value;
      if (!dateOK(day) || day > today()) return '';
      const result = bonusStatus(state(),rule,day);
      return '<p>' + esc(fullDate(result.period.start)) + ' – ' + esc(fullDate(result.period.end)) + '</p>'
        + '<p>Qualifying work: ' + esc(rule.metric === 'gross' ? money(result.measure) : String(result.measure)) + '</p>'
        + total('Qualified award',result.reward)
        + (result.existing ? activityRow(result.existing) : '')
        + (result.discrepancy ? note('Corrected work changes the calculated entitlement. Review the confirmed award and any receipt.') : '');
    };
    const refresh = () => { form.querySelector('[data-bonus-result]').innerHTML = body(); };
    openForm(rule.name, showDate + '<div data-bonus-result aria-live="polite"></div><div class="actions">' + btn('Edit rule','occWorkEditBonus',id) + btn('Delete rule','occWorkDelete','bonuses/' + id,'danger') + '</div>',
      async data => {
        await save(draft => confirmBonus(draft,id,data.measureDate,today()));
        done('Bonus confirmed as owed.');
      }, 'Confirm qualified award', refresh);
    refresh();
  }

  function goalForm(id, job) {
    const old = pick(tables('goals'), id);
    const choices = tables('jobs').map(row => checkbox(esc(row.name), 'job-' + row.id, old?.jobs.includes(row.id) ?? row.id === job));
    const html = field('Goal name','name',old?.name ?? 'Income goal','text','required')
      + '<fieldset><legend>Occupations in this goal</legend><div class="tools">' + choices.join('') + '</div></fieldset>'
      + pair(cash('Target in COP','target',old ? inputMoney(old.target) : ''), select('Measure','measure',[['gross','Gross earned'],['net','Net earned'],['cash','Cash received']],old?.measure ?? 'gross'))
      + select('Period','period',[...bonusPeriods,['custom','Custom dates']],old?.period ?? 'week')
      + pair(date('Custom period start','start',old?.start ?? today()),date('Custom period end','end',old?.end ?? today()))
      + workdays('goalDay',old?.workdays ?? workweek,'Eligible workdays')
      + checkbox('Include bonuses','includeBonus',old?.includeBonus ?? true) + checkbox('Include tips','includeTips',old?.includeTips ?? true);
    openForm(old ? 'Edit income goal' : 'Add income goal',html,async data => {
      const jobs = Object.keys(data).filter(key => key.startsWith('job-')).map(key => key.slice(4));
      check(jobs.length,'Choose at least one occupation.');
      await save(draft => saveIncomeGoal(draft,{
        jobs, name:data.name.trim(), target:amount(data.target), measure:data.measure, period:data.period,
        start:data.start,end:data.end,workdays:readDays(data,'goalDay'),includeBonus:Boolean(data.includeBonus),includeTips:Boolean(data.includeTips)
      },id || undefined));
      done('Income goal saved.');
    });
  }

  function goals(job) {
    const rows = tables('goals').filter(goal => !job || goal.jobs.includes(job));
    return panel('Income goals','Track work-date earnings or actual cash receipts.',rows.map(goal => {
      const stats = goalStatus(state(), goal, today(), (jobIds, start, end) =>
        zeroSum(spendingRows(state(), start, end).filter(row => jobIds.includes(row.jobId)).map(row => row.net)));
      return `<div class="row"><div class="grow"><strong>${esc(goal.name)}</strong><small>${esc(fullDate(stats.period.start))} – ${esc(fullDate(stats.period.end))} · ${goal.measure==='gross'?'Gross earned':goal.measure==='net'?'Net earned':'Cash received'}</small><small>${money(stats.remaining)} remaining · ${stats.eligible} eligible workdays left${stats.average === null ? '' : ' · ' + money(stats.average) + ' per remaining day'}</small></div><strong>${money(stats.progress)} of ${money(goal.target)}</strong>${btn('Edit','occWorkEditGoal',goal.id,'text')}${btn('Delete','occWorkDelete','goals/' + goal.id,'text')}</div>`;
    }).join('') || empty('No income goals.'), tables('jobs').length ? btn('Add goal','occWorkGoal',job ?? '','text') : '');
  }

  function page(id) {
    const profile = state().occupations.profileName;
    const jobs = tables('jobs');
    if (!id || !pick(jobs,id)) {
      return title('Occupations', profile ? 'Profile · ' + esc(profile) : 'Manage your work, expected pay and earnings.', jobs.length ? entryTools() : '')
        + panel('Personal profile','Your name is optional.',profile ? '<p>' + esc(profile) + '</p>' : '',btn('Edit profile','occWorkProfile','','text'))
        + panel('Income sources','Each occupation has its own payout preferences.',jobs.map(job => `<div class="row"><div class="grow"><strong>${esc(job.name)}</strong><small>${esc(label(state(), job.account))} · ${job.end && job.end < today() ? 'Ended' : 'Active'} · ${esc(arrangements.find(([value]) => value === job.arrangement)?.[1] ?? '')}</small></div>${btn('Details','occWorkJob',job.id,'text')}</div>`).join('') || empty('Add an occupation to track work or expected payments.'),btn('Add occupation','occWorkAddJob','','primary'))
        + goals();
    }
    const job = occupation(state(),id);
    const planned = tables('payouts').filter(row => row.job === id);
    const posted = new Set(planned.map(row => row.id));
    const upcoming = payCalendar(job,today(),plus(today(),370)).filter(event => !posted.has(event.id) && event.amount > 0n).slice(0,12);
    const events = planned.map(row => {
      const detail = payoutDetails(state(),row.id);
      return `<div class="row"><div class="grow"><strong>${esc(fullDate(row.date))}</strong><small>${esc(label(state(),row.account))} · ${detail.row?.remaining ? 'Awaiting receipt' : detail.row ? 'Settled' : row.canceled ? 'Canceled' : 'Planned work'}</small></div><strong>${money(detail.row?.remaining ?? 0n)}</strong>${btn('Details','occWorkPayout',row.id,'text')}</div>`;
    });
    const rules = tables('bonuses').filter(row => row.job === id);
    return title(esc(job.name), 'Payouts to ' + esc(label(state(),job.account)),entryTools(id))
      + panel('Occupation terms',esc(fullDate(job.start)) + (job.end ? ' – ' + esc(fullDate(job.end)) : ''),
        '<div class="actions">' + btn('Edit terms','occWorkEditJob',id) + btn('Delete occupation','occWorkDelete','jobs/' + id,'danger') + '</div>')
      + panel('Payout calendar','Scheduled and recorded payouts.',events.join('') + upcoming.map(event => rowForEvent(event,job)).join('') || empty('No payout records.'))
      + panel('Earnings log','Amounts by date worked.',tables('activities').filter(row => row.job===id).sort((a,b) => b.workDate.localeCompare(a.workDate)).map(row => activityRow(row)).join('') || empty('No activities recorded.'))
      + panel('Incentives','Review qualification and confirm an award when it is owed.',rules.map(rule => {
        const status = bonusStatus(state(),rule,today());
        return `<div class="row"><div class="grow"><strong>${esc(rule.name)}</strong><small>${status.existing ? status.discrepancy ? 'Confirmed · qualification changed' : 'Confirmed award' : status.reward ? 'Qualified · awaiting confirmation' : 'Target open'}</small></div><strong>${money(status.reward)}</strong>${btn('Review','occWorkBonus',rule.id,'text')}</div>`;
      }).join('') || empty('No incentive rules.'),btn('Add bonus rule','occWorkAddBonus',id,'text'))
      + goals(id);
  }

  function movementPanel(filters = {}) {
    if (!tables('jobs').length) return '';
    const register = get().route.workFilter ?? 'All';
    const list = tables('activities').filter(row => {
      const details = activityDetails(state(),row);
      const account = pick(tables('payouts'),row.plan)?.account;
      const q = [row.concept,jobName(row.job)].join(' ').toLowerCase();
      return (register === 'All' || register === 'Pending' && (details.remaining > 0n || row.planned) || register === 'Posted' && details.paid > 0n)
        && (!filters.q || q.includes(filters.q.toLowerCase())) && (!filters.type || filters.type === 'In')
        && (!filters.account || filters.account === account) && (!filters.from || row.workDate >= filters.from) && (!filters.until || row.workDate <= filters.until);
    });
    const keys = ['All', 'Pending', 'Posted'];
    return panel('Work activity register','Work dates, expected deposits and linked receipts.',
      '<div class="tabs" aria-label="Work activity status">' + keys.map(key => `<button type="button" data-action="occWorkRegister" data-id="${key}" aria-pressed="${register===key}">${key}</button>`).join('') + '</div>'
      + (list.sort((a,b) => b.workDate.localeCompare(a.workDate)).map(row => activityRow(row)).join('') || empty('No work activity matches these filters.')),entryTools());
  }

  function moveLinks(id) {
    const rows = moveReceiptDetails(state(),id);
    return rows.length ? '<details><summary>Occupation allocations</summary>' + rows.map(row => `<div class="row"><span class="grow">${esc(row.activity?.concept ?? jobName(row.payout.job) + ' payout')}</span><strong>${money(row.amount)}</strong>${btn('View payout','occWorkPayout',row.payout.id,'text')}</div>`).join('') + '</details>' : '';
  }

  function payoutLinks(row) {
    return row.occupation ? btn('Open occupation payout','occWorkPayout',row.payout ?? row.id,'text') : '';
  }

  function plannedPayroll(rows) {
    const payroll = rows.filter(row => row.payEvent);
    const shown = payroll.slice(0,80);
    return payroll.length ? panel('Occupation paydays',`${payroll.length} expected paydays`,
      shown.map(row => rowForEvent({id:row.id,date:row.date,amount:row.amount},occupation(state(),row.occupation))).join('')
      + (shown.length < payroll.length ? note('Showing the first ' + shown.length + ' paydays. Open Occupations for the individual pay calendars.') : '')) : '';
  }

  async function dispatch(action, id) {
    switch (action) {
      case 'occWorkProfile': editProfile(); break;
      case 'occWorkAddJob': jobForm(); break;
      case 'occWorkEditJob': jobForm(id); break;
      case 'occWorkJob': closeForm(true); navigate({page:'Occupations',id}); break;
      case 'occWorkAdd': activityForm(id || undefined); break;
      case 'occWorkEditActivity': activityForm(undefined,id); break;
      case 'occWorkActivity': activityDialog(id); break;
      case 'occWorkPayout': payoutDialog(idFromKey(id)); break;
      case 'occWorkReceipt': receiptForm(id,false); break;
      case 'occWorkMatch': receiptForm(id,true); break;
      case 'occWorkReschedule': rescheduleForm(id); break;
      case 'occWorkUnlink': unlinkForm(...id.split('/')); break;
      case 'occWorkDelete': deleteForm(...id.split('/')); break;
      case 'occWorkBonus': bonusDialog(id); break;
      case 'occWorkAddBonus': bonusForm(id); break;
      case 'occWorkEditBonus': bonusForm(undefined,id); break;
      case 'occWorkGoal': goalForm(undefined,id); break;
      case 'occWorkEditGoal': goalForm(id); break;
      case 'occWorkRegister': navigate({...get().route,workFilter:id}); break;
      default: return false;
    }
    return true;
  }

  return {page, dispatch, movementPanel, moveLinks, payoutLinks, plannedPayroll};
}
