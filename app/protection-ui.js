import {amount, check, inputMoney, label, money, month, plus, slotByKey, tag, uid} from './model.js';
import {addSpendingPlan, dropProtection, evaluateSpendingPlan, fundingWarnings, saveBudget, saveEarmark, spendingCapacity} from './protection.js';

export function createProtectionUI(ui) {
    const {state, btn, field, select, checkbox, note, empty, title, panel, total, pair, fullDate, esc, openForm, save, done, navigate, recordRecovery} = ui;
    const dateField = (label, name, value, extra = '') => field(label, name, value, 'date', 'required ' + extra);
    const cashField = (label, name, value = '') => field(label, name, value, 'text', 'required inputmode="decimal"');
    const accountOptions = (s, existing = '') => s.accounts.filter(item => !item.archived || item.id === existing).map(item => [item.id, item.name]);
    const range = (start, end) => fullDate(start) + ' – ' + fullDate(end);
    const clone = s => structuredClone(s);
    const protectionRoute = account => ({page: 'Home', detail: 'protection', capacityAccount: account});
    const previewId = 'protection-preview';
    const previewBody = `<div id="${previewId}" aria-live="polite"></div>`;
    const display = () => document.getElementById(previewId);
    const input = e => Object.fromEntries(new FormData(e.target.form));

    function updatePreview(read, initial) {
        const paint = values => {
            const preview = display();
            if (!preview) return;
            try { preview.innerHTML = read(values); }
            catch (error) { preview.innerHTML = `<p class="muted">${esc(error.message)}</p>`; }
        };
        queueMicrotask(() => paint(initial));
        return e => paint(input(e));
    }

    function card() {
        const {s, day, f} = state();
        const capacity = spendingCapacity(s, day, f);
        return `<button class="card" data-action="spendingCapacity"><span class="flex">${ui.icon ? '<span class="tile green">' + ui.icon('wallet') + '</span>' : ''}Safe to Spend today</span><strong>${money(capacity.safe)}</strong><small>${capacity.gap ? 'Funding gap ' + money(capacity.gap) : 'After commitments and protected funds'}</small></button>`;
    }

    function warningPanel() {
        const {s, f} = state();
        const rows = fundingWarnings(s, f);
        if (!rows.length) return '';
        return panel('Account funding warnings', 'Projected using scheduled account activity', rows.map(warning =>
            `<div class="row"><div class="grow"><strong>${esc(label(s, warning.account))}</strong><small>${fullDate(warning.date)} · Funding gap ${money(warning.deficit)}</small></div>${btn('Plan funding transfer', 'fundAccount', warning.account + '/' + warning.date)}</div>`).join(''));
    }

    function homeDetails() {
        const {s, day, f} = state();
        const x = spendingCapacity(s, day, f);
        return panel('Cash after commitments', range(day, x.through), total('Funds after covering overdue and next 30 days', x.cashAfterCommitments), btn('Spending capacity', 'spendingCapacity', '', 'text')) + warningPanel();
    }

    function occurrenceName(s, key) {
        const row = key ? slotByKey(s, key) : null;
        return row ? `${tag(s, row.tag)?.name ?? 'Payment'} · ${fullDate(row.date)}` : 'Linked date is outside the current schedule';
    }

    function view() {
        const {s, day, f, route} = state();
        const x = spendingCapacity(s, day, f);
        const selected = route.capacityAccount;
        const funds = x.byAccount.get(selected);
        const selectedBudget = x.budgets.find(item => item.record.id === route.capacityBudget);
        if (selectedBudget) return budgetRecords(selectedBudget, route.recordsPage);
        const accounts = s.accounts.map(account => {
            const balance = x.byAccount.get(account.id);
            return `<div class="row"><div class="grow"><strong>${esc(account.name)}</strong><small>Current ${money(balance.current)} · Commitments ${money(balance.committed)}${balance.gap ? ' · Gap ' + money(balance.gap) : ''}</small></div><strong>${money(balance.safe)}</strong>${btn(selected === account.id ? 'Viewing' : 'Breakdown', 'spendAccount', account.id, 'text')}</div>`;
        }).join('');
        const accountDetail = funds ? `<div class="notice"><strong>${esc(label(s, selected))}</strong>${total('Current funds', funds.current)}${total('Account commitments', funds.committed)}${total('Protection in account', funds.extraProtection)}${total('Safe from this account', funds.safe)}${funds.gap ? total('Account funding gap', funds.gap) : ''}${btn('Open account records', 'account', selected, 'text')}</div>` : '';
        const budgets = x.budgets.map(({record, gross, recovered, spent, committed, uncommitted, over, protectedAmount, overlap}) =>
            `<details><summary>${esc(record.name)} · ${money(record.amount)}</summary><small>${range(record.start, record.end)} · ${esc(s.subcategories.find(category => category.id === record.subId)?.name)}</small>${total('Gross spending', gross)}${total('Recovered', recovered)}${total('Net spent', spent)}${total('Open commitments', committed)}${total('Uncommitted allowance', uncommitted)}${over ? total('Over budget', over) : ''}${total('Protected allowance', protectedAmount)}${overlap ? total('Covered by linked earmarks', overlap) : ''}<div class="actions">${btn('View budget records', 'budgetRecords', record.id, 'text')}${btn('Edit budget', 'budgetEdit', record.id)}${btn('Delete', 'budgetDelete', record.id, 'danger')}</div></details>`
        ).join('');
        const earmarks = x.earmarks.map(({record, remaining, covered, extra}) =>
            `<details><summary>${esc(record.name)} · ${money(remaining)} reserved</summary><p>${esc(record.account ? label(s, record.account) : 'Combined funds')}${record.occurrence ? ' · ' + esc(occurrenceName(s, record.occurrence)) : ''}</p>${total('Original reserve', record.amount)}${total('Used on linked payment', BigInt(record.amount) - remaining)}${total('Covered by commitments', covered)}${total('Additional protection', extra)}<div class="actions">${record.occurrence ? btn('Open payment', 'occ', record.occurrence, 'text') : ''}${btn('Edit earmark', 'earmarkEdit', record.id)}${btn('Release or delete', 'earmarkDelete', record.id, 'danger')}</div></details>`
        ).join('');
        const unassigned = x.byAccount.get('?')?.committed ?? 0n;
        return title('Safe to Spend today', range(day, x.through), btn('Simulate a purchase', 'simulatePurchase', selected, 'primary')) +
            panel('Available across accounts', 'Overdue and the next 30 calendar days', total('Current Balance', x.current) + total(btn('Overdue commitments', 'queue', 'due', 'text'), x.overdue) + total(btn('Next 30 days of commitments', 'queue', 'commitments', 'text'), x.upcoming) + total('Cash after commitments', x.cashAfterCommitments) + total('Additional protected funds', x.extraProtection) + total('Safe to Spend', x.safe) + (x.gap ? total('Funding gap', x.gap) : '')) +
            panel('Safe to Spend from an account', 'Limited by both the account and combined funds', accountDetail + accounts + (unassigned ? total('Commitments awaiting account assignment', unassigned) : '') || empty('Add an account to check its available funds.')) +
            panel('Category budgets', 'Periods and protected allowances', budgets || empty('No category budgets.'), btn('Add budget', 'budgetEdit')) +
            panel('Earmarked funds', 'Money set aside for a purpose', earmarks || empty('No earmarked funds.'), btn('Add earmark', 'earmarkEdit')) + warningPanel();
    }

    function budgetRecords(budget, requestedPage = 0) {
        const {s} = state();
        const {record, posted, relevant} = budget;
        const entries = [
            ...posted.map(row => ({date: row.date, name: row.concept, value: row.net, action: 'movement', id: row.move, kind: row.recovered ? 'Recovery' : 'Posted expense'})),
            ...relevant.map(row => ({date: row.date, name: tag(s, row.tag)?.name ?? 'Payment', value: row.remaining, action: 'occ', id: row.key, kind: 'Unpaid commitment'})),
        ].sort((a, b) => b.date.localeCompare(a.date));
        const size = 30;
        const lastPage = Math.max(0, Math.ceil(entries.length / size) - 1);
        const page = Math.max(0, Math.min(lastPage, requestedPage));
        const pageRows = entries.slice(page * size, (page + 1) * size);
        const rows = pageRows.map(row => `<div class="row"><div class="grow"><strong>${esc(row.name)}</strong><small>${fullDate(row.date)} · ${row.kind}</small></div><strong>${money(row.value)}</strong>${btn('Details', row.action, row.id, 'text')}</div>`).join('');
        const controls = (page > 0 ? btn('Previous', 'budgetRecordPage', record.id + '/' + (page - 1)) : '') +
            (page < lastPage ? btn('Next', 'budgetRecordPage', record.id + '/' + (page + 1)) : '');
        return title(esc(record.name), range(record.start, record.end)) +
            panel('Budget records', `${entries.length} matching records`, rows || empty('No spending or commitments in this period.'), controls);
    }

    function budgetForm(id) {
        const {s, day, f} = state();
        const record = s.protection?.budgets.find(item => item.id === id);
        const start = day.slice(0, 7) + '-01';
        const current = record ?? {name: '', subId: '', start, end: plus(month(start, 1), -1), amount: '', protect: false, account: ''};
        const categories = [...s.subcategories].sort((a, b) => (a.major + ' ' + a.name).localeCompare(b.major + ' ' + b.name));
        const draft = d => ({id: record?.id ?? uid(), name: d.name.trim(), subId: d.subId, start: d.start, end: d.end, amount: amount(d.amount), protect: Boolean(d.protect), account: d.account});
        const preview = d => {
            const copy = clone(s);
            const budget = saveBudget(copy, draft(d));
            const result = spendingCapacity(copy, day, f);
            const row = result.budgets.find(item => item.record.id === budget.id);
            return total('Net spent', row.spent) + total('Open commitments', row.committed) + total('Uncommitted allowance', row.uncommitted) + total('Safe to Spend after saving', result.safe);
        };
        const values = {...current, protect: current.protect ? 'on' : '', amount: current.amount ? inputMoney(current.amount) : ''};
        const body = field('Budget name', 'name', values.name, 'text', 'required') + select('Subcategory', 'subId', [['', 'Choose a subcategory'], ...categories.map(item => [item.id, item.major + ' · ' + item.name])], values.subId) +
            pair(dateField('From', 'start', values.start), dateField('Through', 'end', values.end)) + cashField('Budget ceiling · COP', 'amount', values.amount) +
            checkbox('Protect the remaining uncommitted allowance in Safe to Spend', 'protect', current.protect) + select('Holding account for protected funds', 'account', [['', 'Combined funds'], ...accountOptions(s, current.account)], current.account) + previewBody;
        openForm(record ? 'Edit budget' : 'Add budget', body, async d => {
            const budget = draft(d);
            await save(data => saveBudget(data, budget));
            done('Budget saved.');
        }, 'Save budget', updatePreview(preview, values));
    }

    function earmarkForm(id, key = '') {
        const {s, day, f} = state();
        const record = s.protection?.earmarks.find(item => item.id === id);
        const linked = key ? slotByKey(s, key) : null;
        const current = record ?? {name: linked ? tag(s, linked.tag)?.name ?? '' : '', amount: linked ? String(linked.remaining) : '', account: linked?.from !== '?' ? linked?.from ?? '' : '', occurrence: key, budgetId: ''};
        const pending = new Map(f.rows.filter(row => row.remaining > 0n && row.type === 'Out').map(row => [row.key, row]));
        if (current.occurrence && !pending.has(current.occurrence)) pending.set(current.occurrence, slotByKey(s, current.occurrence));
        const payments = [...pending].map(([key, row]) => [key, row ? `${tag(s, row.tag)?.name ?? 'Payment'} · ${fullDate(row.date)} · ${money(row.remaining)} unpaid` : 'Linked date is outside the current schedule']);
        const budgets = (s.protection?.budgets ?? []).map(item => [item.id, item.name]);
        const draft = d => ({id: record?.id ?? uid(), name: d.name.trim(), account: d.account, amount: amount(d.amount), occurrence: d.occurrence, budgetId: d.budgetId});
        const preview = d => {
            const copy = clone(s);
            const earmark = saveEarmark(copy, draft(d));
            const result = spendingCapacity(copy, day, f);
            const row = result.earmarks.find(item => item.record.id === earmark.id);
            return total('Remaining reserve', row.remaining) + total('Covered by the linked commitment', row.covered) + total('Additional reserve', row.extra) + total('Safe to Spend after saving', result.safe);
        };
        const values = {...current, amount: current.amount ? inputMoney(current.amount) : ''};
        const body = field('Purpose', 'name', current.name, 'text', 'required') + cashField('Reserve amount · COP', 'amount', values.amount) +
            select('Holding account', 'account', [['', 'Combined funds'], ...accountOptions(s, current.account)], current.account) +
            select('Linked outgoing payment', 'occurrence', [['', 'No linked payment'], ...payments], current.occurrence) +
            select('Also covers this budget’s uncommitted allowance', 'budgetId', [['', 'No budget overlap'], ...budgets], current.budgetId) + previewBody;
        openForm(record ? 'Edit earmark' : 'Add earmark', body, async d => {
            const earmark = draft(d);
            await save(data => saveEarmark(data, earmark));
            done('Earmark saved.');
        }, 'Save earmark', updatePreview(preview, values));
    }

    function deleteForm(collection, id) {
        const {s, day, f} = state();
        const record = s.protection?.[collection].find(item => item.id === id);
        check(record, 'This protection record is unavailable.');
        const before = spendingCapacity(s, day, f);
        const next = clone(s);
        dropProtection(next, collection, id);
        const after = spendingCapacity(next, day, f);
        const earmark = collection === 'earmarks' ? before.earmarks.find(item => item.record.id === id) : null;
        const covered = collection === 'budgets' ? before.earmarks.filter(item => item.record.budgetId === id) : [];
        const detail = earmark?.row ? `<p>Linked payment ${esc(occurrenceName(s, earmark.record.occurrence))}</p>${total('Unpaid on linked payment', earmark.row.remaining)}${total('Cash already applied', earmark.row.paid)}` : '';
        openForm('Delete ' + (earmark ? 'earmark' : 'budget'), `<p>${esc(record.name)}</p>${total('Safe to Spend before', before.safe)}${total('Safe to Spend after', after.safe)}${detail}${covered.length ? note('Earmarks losing their budget coverage link · ' + covered.map(item => esc(item.record.name)).join(', ')) : ''}${note('Recover this change later in Data & Settings.')}`, async () => {
            await save(data => {
                const snapshot = clone(data);
                dropProtection(data, collection, id);
                recordRecovery(data, snapshot, record.name);
            });
            done('Protection deleted.');
        }, 'Delete and keep in recovery');
    }

    function simulateForm(account) {
        const {s, day, f} = state();
        const accounts = accountOptions(s);
        check(accounts.length, 'Add an account before simulating a purchase.');
        const planId = uid();
        const current = spendingCapacity(s, day, f);
        openForm('Simulate a purchase', field('Purchase concept', 'concept', '') + cashField('Price · COP', 'amount') +
            dateField('Purchase date', 'date', day, `min="${esc(day)}"`) + select('Paying account', 'account', accounts, account || accounts[0][0]), async d => {
            const draft = {id: planId, type: 'Out', date: d.date, amount: amount(d.amount), from: d.account, concept: d.concept.trim() || 'Planned expense'};
            const draftResult = evaluateSpendingPlan(s, day, draft);
            const {forecast, capacity} = draftResult;
            const settings = forecast.forecastSettings;
            const scenario = `${settings.value} ${settings.unit} · ${range(day, forecast.end)} · Income ${settings.income ? 'On' : 'Off'} · Charges ${settings.charges ? 'On' : 'Off'}`;
            const accountShort = fundingWarnings(s, forecast).find(item => item.account === d.account);
            const body = `<p>${esc(draft.concept)} · ${money(draft.amount)} · ${fullDate(draft.date)} · ${esc(label(s, d.account))}</p>` +
                total('Safe to Spend before', current.safe) + total('Safe to Spend after', capacity.safe) +
                total('Safe in paying account before', current.byAccount.get(d.account).safe) + total('Safe in paying account after', capacity.byAccount.get(d.account).safe) +
                (capacity.gap ? total('Funding gap after purchase', capacity.gap) : '') +
                `<h3>Real Balance scenario</h3><p>${esc(scenario)}</p>${total('Lowest balance before · ' + fullDate(f.low.date), f.low.value)}${total('Lowest balance after · ' + fullDate(forecast.low.date), forecast.low.value)}` +
                `<p>First shortfall before · ${f.short ? fullDate(f.short.date) + ' · ' + money(-f.short.value) : 'None'}</p><p>First shortfall after · ${forecast.short ? fullDate(forecast.short.date) + ' · ' + money(-forecast.short.value) : 'None'}</p>` +
                `<p>First paying-account shortfall after · ${accountShort ? fullDate(accountShort.date) + ' · ' + money(accountShort.deficit) : 'None'}<br><small>Uses scheduled account activity independently of forecast settings.</small></p>`;
            openForm('Purchase scenario', body, async () => {
                await save(data => addSpendingPlan(data, day, draft));
                done('Purchase added to Planned.', btn('Open purchase', 'occ', planId + '/0', 'text'));
            }, 'Add to Planned');
        }, 'Preview purchase');
    }

    function fundForm(id) {
        const {s, day, f} = state();
        const [destination, warningDate] = id.split('/');
        const operational = f.operationalPoints ?? f.points;
        const date = warningDate < day ? day : warningDate;
        const warning = operational.find(point => point.date >= date && (point.accounts[destination] ?? 0n) < 0n) ?? operational.find(point => (point.accounts[destination] ?? 0n) < 0n);
        check(warning, 'This account has no projected shortage.');
        const accounts = accountOptions(s).filter(([key]) => key !== destination);
        check(accounts.length, 'Add another paying account before planning a funding transfer.');
        const planId = uid();
        const initial = {date: warning.date, amount: inputMoney(-warning.accounts[destination]), source: accounts[0][0]};
        const draft = d => ({id: planId, type: 'Self', date: d.date, from: d.source, to: destination, amount: amount(d.amount), concept: 'Fund ' + label(s, destination)});
        const before = operational.find(point => point.date === warning.date);
        const read = d => {
            const result = evaluateSpendingPlan(s, day, draft(d));
            const points = result.forecast.operationalPoints ?? result.forecast.points;
            const after = points.find(point => point.date === warning.date);
            const onTransfer = points.find(point => point.date === d.date) ?? after;
            const beforeTransfer = operational.findLast(point => point.date <= d.date) ?? before;
            return `<p>Projected on ${fullDate(d.date)}</p>` + total(esc(label(s, d.source)) + ' before transfer', beforeTransfer.accounts[d.source]) + total(esc(label(s, d.source)) + ' after transfer', onTransfer.accounts[d.source]) +
                total(esc(label(s, destination)) + ' before transfer', beforeTransfer.accounts[destination]) + total(esc(label(s, destination)) + ' after transfer', onTransfer.accounts[destination]) +
                `<p>Projected on original shortfall date · ${fullDate(warning.date)}</p>` + total(esc(label(s, destination)) + ' before', before.accounts[destination]) + total(esc(label(s, destination)) + ' after', after.accounts[destination]) +
                (onTransfer.accounts[d.source] < 0n ? note('This transfer leaves the funding account short by ' + money(-onTransfer.accounts[d.source]) + '.') : '');
        };
        const body = `<p>Receiving account <strong>${esc(label(s, destination))}</strong></p>${total('Amount needed', -warning.accounts[destination])}<p>Latest useful date ${fullDate(warning.date)}</p>` +
            select('Funding account', 'source', accounts, initial.source) + cashField('Amount · COP', 'amount', initial.amount) +
            dateField('Transfer date', 'date', initial.date, `min="${esc(day)}" max="${esc(warning.date)}"`) + previewBody;
        openForm('Plan funding transfer', body, async d => {
            const plan = draft(d);
            check(plan.date <= warning.date, 'Use the shortfall date or an earlier date.');
            await save(data => addSpendingPlan(data, day, plan));
            done('Transfer added to Planned.', btn('Open transfer', 'occ', planId + '/0', 'text'));
        }, 'Save planned transfer', updatePreview(read, initial));
    }

    async function dispatch(action, id) {
        switch (action) {
        case 'spendingCapacity': navigate(protectionRoute()); break;
        case 'spendAccount': navigate(protectionRoute(id)); break;
        case 'budgetEdit': budgetForm(id); break;
        case 'budgetDelete': deleteForm('budgets', id); break;
        case 'budgetRecords': navigate({...protectionRoute(), capacityBudget: id}); break;
        case 'budgetRecordPage': {
            const [budget, page] = id.split('/');
            navigate({...protectionRoute(), capacityBudget: budget, recordsPage: Number(page)}, false);
            break;
        }
        case 'earmarkEdit': earmarkForm(id); break;
        case 'earmarkOccurrence': earmarkForm('', id); break;
        case 'earmarkDelete': deleteForm('earmarks', id); break;
        case 'simulatePurchase': simulateForm(id); break;
        case 'fundAccount': fundForm(id); break;
        default: return false;
        }
        return true;
    }

    return {card, homeDetails, view, dispatch};
}
