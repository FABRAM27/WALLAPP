const DAY_MS = 86400000;
const MAX_VALUES = Object.freeze({Days: 36600, Months: 1200, Years: 100});
export const defaultWindow = Object.freeze({value: 30, unit: 'Days'});
export const defaultForecast = Object.freeze({...defaultWindow, income: true, charges: true});
export const monthlyInterval = Object.freeze({value: 1, unit: 'Months'});
export const dayConventions = Object.freeze(['inclusive', 'elapsed', 'period-end']);

function dateText(date) {
  if (!Number.isFinite(+date) || date.getUTCFullYear() < 0 || date.getUTCFullYear() > 9999) return null;
  return date.toISOString().slice(0, 10);
}

function dateObject(date) {
  return new Date(date + 'T12:00:00Z');
}

export function dateOK(date) {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && dateText(dateObject(date)) === date;
}

export function plus(date, days) {
  const result = dateObject(date);
  result.setUTCDate(result.getUTCDate() + days);
  return dateText(result);
}

export function month(date, months) {
  const result = dateObject(date);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months + 1, 0);
  result.setUTCDate(Math.min(result.getUTCDate(), day));
  return dateText(result);
}

export function elapsedDays(first, last) {
  return Math.round((dateObject(last) - dateObject(first)) / DAY_MS);
}

function elapsedMonths(first, last) {
  return (Number(last.slice(0, 4)) - Number(first.slice(0, 4))) * 12 +
    Number(last.slice(5, 7)) - Number(first.slice(5, 7));
}

export function readWindow(value, unit) {
  if (!Object.hasOwn(MAX_VALUES, unit)) throw Error('Choose Days, Months or Years.');
  if (!/^\d+$/.test(String(value).trim()) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) {
    throw Error('Enter a positive whole number.');
  }
  if (Number(value) > MAX_VALUES[unit]) throw Error('Enter up to ' + MAX_VALUES[unit] + ' ' + unit.toLowerCase() + '.');
  return {value: Number(value), unit};
}

export function windowEnd(start, window) {
  const {value, unit} = readWindow(window.value, window.unit);
  const end = unit === 'Days' ? plus(start, value - 1) : month(start, unit === 'Years' ? value * 12 : value);
  if (!end) throw Error('The selected range ends beyond the supported calendar.');
  return end;
}

function cadence(term) {
  const {value, unit} = term.interval ?? monthlyInterval;
  const anchor = term.anchorDate ?? term.date;
  const index = term.anchorIndex ?? term.start;
  const service = unit === 'Days' && term.convention === 'period-end' && term.anchorDate;
  const every = unit === 'Days' && (term.convention ?? 'inclusive') === 'inclusive'
    ? Math.max(1, value - 1)
    : unit === 'Years' ? value * 12 : value;
  return {anchor, index, every, daily: unit === 'Days', serviceOffset: service ? value - 1 : 0};
}

export function recurringDate(term, index) {
  const rule = cadence(term);
  const distance = (index - rule.index) * rule.every;
  return rule.daily ? plus(rule.anchor, distance + rule.serviceOffset) : month(rule.anchor, distance);
}

export function firstRecurringIndex(term, date) {
  const rule = cadence(term);
  const count = rule.daily
    ? Math.ceil((elapsedDays(rule.anchor, date) - rule.serviceOffset) / rule.every)
    : Math.floor(elapsedMonths(rule.anchor, date) / rule.every);
  const index = Math.max(term.start, rule.index + count);
  const due = recurringDate(term, index);
  return due && due < date ? index + 1 : index;
}
