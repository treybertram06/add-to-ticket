// Turns what was read from a listing into what RepairDesk stores.
const MAX_NAME = 120;

export function shortTitle(title) {
  const clean = String(title ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= 80) return clean;
  // Marketplace titles put the product first and keywords after a separator.
  const cuts = [...clean.matchAll(/\s*(?:,|\||;|\s[-–—]\s|\s?【|\s?\[)/g)].map((m) => m.index).filter((i) => i >= 20 && i <= 90);
  if (cuts.length) return clean.slice(0, cuts.at(-1)).trim();
  return clean.slice(0, 80).replace(/\s+\S*$/, '').trim();
}

export function suggestedName(part) {
  const option = (part.options ?? []).map((o) => o.value).filter(Boolean).join(', ');
  const base = shortTitle(part.title);
  const name = option && !base.toLowerCase().includes(option.toLowerCase()) ? `${base} (${option})` : base;
  return name.slice(0, MAX_NAME);
}

export function orderNotes(part, staffName) {
  const lines = [];
  for (const o of part.options ?? []) if (o.value) lines.push(o.name ? `${o.name}: ${o.value}` : o.value);
  if (part.price) lines.push(`Price: ${part.price}${part.quantity > 1 ? ' each' : ''}`);
  if (staffName) lines.push(`Added by ${staffName}`);
  return lines.join('\n');
}

export function requestBody(part, { supplierId, staffName } = {}) {
  const body = {
    name: part.name.trim().slice(0, 255),
    specialPart: {
      required_qty: part.quantity,
      order_link: part.link,
      order_notes: orderNotes(part, staffName),
    },
  };
  if (supplierId) body.vendor = Number(supplierId);
  return body;
}

// The same product can be reached through many addresses, so links are compared
// by site and product number.
export function productKey(link) {
  const amazon = /amazon\.[a-z.]+\/(?:.*\/)?(?:dp|gp\/product)\/([A-Z0-9]{10})/i.exec(link ?? '');
  if (amazon) return `amazon:${amazon[1].toUpperCase()}`;
  const ali = /aliexpress\.[a-z.]+\/item\/(?:[^/]*\/)?(\d+)\.html/i.exec(link ?? '');
  if (ali) return `aliexpress:${ali[1]}`;
  return link || null;
}

const sameText = (a, b) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

// AliExpress uses one product number for every option, so the name must match too.
export function findDuplicate(orders, ticketId, part) {
  const key = productKey(part.link);
  return orders.find((o) => {
    if (Number(o.ticket_id) !== Number(ticketId)) return false;
    const sameProduct = key && productKey(o.order_link) === key;
    return sameProduct && (key.startsWith('amazon:') || sameText(o.name, part.name));
  });
}
