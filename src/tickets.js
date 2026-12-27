// Shapes RepairDesk tickets for the panel and searches them.

export function toTicket(raw) {
  return {
    id: raw.id,
    number: raw.order_id,
    customer: raw.customer_name ?? '',
    phone: raw.customer_mobile ?? '',
    email: raw.customer_email ?? '',
    created: raw.created_date ?? '',
    lines: (raw.items ?? []).map((i) => ({
      id: i.id,
      device: i.device_name ?? '',
      repair: i.name ?? '',
      status: i.status ?? '',
      imei: i.imei ?? '',
      serial: i.serial ?? '',
    })),
  };
}

const digits = (s) => String(s ?? '').replace(/\D/g, '');

export function searchLocal(tickets, query) {
  const text = query.trim().toLowerCase();
  // Match from the start of a word, so "air" finds iPad Air and not "Repair".
  const terms = text.split(/\s+/).filter(Boolean).map((w) => new RegExp(`(?<![a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  const number = /^[+\d\s().-]+$/.test(text) ? digits(text) : '';
  return tickets.filter((t) => {
    if (number.length >= 3 && (digits(t.phone).includes(number) || digits(t.number).includes(number))) return true;
    const hay = [t.number, t.customer, t.email, ...t.lines.flatMap((l) => [l.device, l.repair, l.imei, l.serial])].join(' ').toLowerCase();
    return terms.every((w) => w.test(hay));
  });
}

// RepairDesk matches phone numbers as they were typed, so "6045550143" does not
// find "+1 604 555 0143". Ask for the usual spellings as well.
export function remoteQueries(query) {
  const text = query.trim();
  if (/^t-?\d+$/i.test(text)) return [{ order_id: digits(text) }];
  if (/^[+\d\s().-]+$/.test(text)) {
    let n = digits(text);
    if (n.length < 3) return [];
    if (n.length === 11 && n.startsWith('1')) n = n.slice(1);
    if (n.length >= 14) return [{ imei: n }];
    const out = [];
    if (n.length <= 6) out.push({ order_id: n });
    const groups = n.length === 10 ? [n.slice(0, 3), n.slice(3, 6), n.slice(6)] : n.length === 7 ? [n.slice(0, 3), n.slice(3)] : [n];
    for (const spelling of new Set([groups.join(''), groups.join(' '), groups.join('-')])) out.push({ customer_mobile: spelling });
    return out;
  }
  if (text.includes('@')) return [{ customer_email: text }];
  if (text.length < 2) return [];
  const out = [{ customer_name: text }];
  if (/^(?=.*\d)[a-z0-9]{8,}$/i.test(text)) out.push({ serial: text });
  return out;
}

export function mergeTickets(...lists) {
  const byId = new Map();
  for (const t of lists.flat()) if (!byId.has(t.id)) byId.set(t.id, t);
  return [...byId.values()].sort((a, b) => b.created.localeCompare(a.created));
}
