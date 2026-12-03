import {upgradeLedger} from './management.js';
import {check,dateOK} from './model.js';
import {defaultForecast,defaultWindow,monthlyInterval,readWindow} from './calendar.js';
import {blankOccupations,validateOccupations} from './occupations.js';
import {createProtection,validateProtection} from './protection.js';
import {createReporting,validateReporting} from './reporting.js';

export const currentSchema = 3;

export function upgradeCurrent(s) {
  if (s.schema === currentSchema) return s;
  upgradeLedger(s);
  s.preferences = {
    upcoming: {...defaultWindow},
    forecast: {...defaultForecast},
  };
  s.occupations = blankOccupations();
  s.protection = createProtection();
  s.reporting = createReporting();
  for (const series of s.schedules.filter(row=>row.kind==='bill')) {
    for (const terms of series.terms) terms.interval ??= {...monthlyInterval};
  }
  s.schema = currentSchema;
  return s;
}

export function validateCurrent(s) {
  const {upcoming, forecast} = s.preferences ?? {};
  for (const window of [upcoming, forecast]) {
    check(window && typeof window.value === 'number', 'Invalid ledger timeframe.');
    readWindow(window.value,window.unit);
  }
  check(typeof forecast.income === 'boolean' && typeof forecast.charges === 'boolean',
    'Invalid forecast inclusion settings.');
  const centavos = value => typeof value === 'string' && /^-?(0|[1-9]\d*)$/.test(value);
  for (const account of s.accounts) {
    if (account.verifications==null) continue;
    check(Array.isArray(account.verifications), 'Invalid account verification history.');
    const ids=new Set();
    for (const v of account.verifications) {
      check(typeof v.id==='string' && v.id && !ids.has(v.id) && dateOK(v.date) &&
        centavos(v.observed) && centavos(v.calculated), 'Invalid balance verification.');
      ids.add(v.id);
    }
  }
  check(s.occupations && s.protection && s.reporting, 'Missing Wallapp 0.3 data.');
  validateOccupations(s);
  validateProtection(s);
  validateReporting(s);
}
