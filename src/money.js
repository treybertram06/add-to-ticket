// Reads listing prices and works out which currency a shop keeps its costs in.
export const CURRENCIES = ['CAD', 'USD', 'GBP', 'EUR', 'AUD', 'NZD'];

const PREFIXES = { C: 'CAD', CA: 'CAD', US: 'USD', AU: 'AUD', A: 'AUD', NZ: 'NZD' };

// "CAD $1,021.35" becomes { amount: 1021.35, currency: 'CAD' }.
export function readPrice(raw) {
  const text = String(raw ?? '').toUpperCase();
  const digits = /\d[\d.,]*/.exec(text)?.[0].replace(/[.,]+$/, '');
  if (!digits) return null;
  // The last separator marks the cents only when one or two digits follow it.
  const [, whole, cents = '0'] = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(digits);
  const amount = Number(`${whole.replace(/[.,]/g, '')}.${cents}`);
  const code = /[A-Z]{3}/.exec(text)?.[0];
  const prefix = /([A-Z]{1,2})\s?\$/.exec(text)?.[1];
  const currency =
    code ?? (text.includes('£') ? 'GBP' : text.includes('€') ? 'EUR' : text.includes('$') ? (prefix ? PREFIXES[prefix] : 'USD') : null) ?? null;
  return { amount, currency };
}

const CANADA =
  /^America\/(Vancouver|Edmonton|Calgary|Toronto|Winnipeg|Halifax|St_Johns|Regina|Moncton|Montreal|Whitehorse|Yellowknife|Dawson|Dawson_Creek|Fort_Nelson|Creston|Swift_Current|Iqaluit|Inuvik|Glace_Bay|Goose_Bay|Thunder_Bay)$/;

// Only a first guess. Settings shows it and lets the shop change it.
export function guessCurrency(zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '') {
  if (CANADA.test(zone)) return 'CAD';
  if (zone === 'Europe/London') return 'GBP';
  if (zone.startsWith('Europe/')) return 'EUR';
  if (zone.startsWith('Australia/')) return 'AUD';
  if (zone === 'Pacific/Auckland') return 'NZD';
  return 'USD';
}
