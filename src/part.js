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

// RepairDesk stores "&" in a part name as "&amp;" and removes anything in <>.
export const partName = (name) => name.replace(/\s*&\s*/g, ' and ').replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 255);

export function suggestedName(part) {
  const option = (part.options ?? []).map((o) => o.value).filter(Boolean).join(', ');
  const base = shortTitle(part.title);
  const name = option && !base.toLowerCase().includes(option.toLowerCase()) ? `${base} (${option})` : base;
  return name.slice(0, MAX_NAME);
}

// RepairDesk shows the note in a one-line box, so line breaks would vanish there.
// `cost` is in the shop's currency. The listed price is noted only when the cost
// field can't show it.
export function orderNotes(part, { staffName, costSaved } = {}) {
  const notes = [];
  for (const o of part.options ?? []) {
    if (o.value) notes.push(o.name ? `${o.name.replace(/ name$/i, '')}: ${o.value}` : o.value);
  }
  if (!costSaved && part.cost) notes.push(`Unit cost: ${part.cost.toFixed(2)}`);
  if (part.foreignPrice) notes.push(`Listed at ${part.foreignPrice}`);
  if (staffName) notes.push(`Added by ${staffName}`);
  return notes.join(' | ');
}

// RepairDesk takes a cost only as part of a full stock record. `like` is the
// stock record of an earlier special order, so tax classes match the shop's own.
// The retail price stays 0: the repair line already holds what the customer pays.
function stockRecord(part, like) {
  return {
    cost_price: part.cost,
    retail_price: 0,
    sale_price: 0,
    minimum_price: 0,
    in_stock: 0,
    required_qty: part.quantity,
    tax_class: like?.tax_class ?? 0,
    tax_class_2: like?.tax_class_2 ?? 0,
    valuation_method: like?.valuation_method ?? 1,
    stock_warning: like?.stock_warning ?? 0,
    reorder_level: like?.reorder_level ?? 0,
    inv_adj_create_id: 0,
    average_job_time: 0,
    is_line_commission: false,
    tax_code_avalara: null,
    notes: null,
  };
}

// Orders the part for the ticket without putting it under Attached Parts. Used when
// attach.js can't.
export function requestBody(part, { supplierId, staffName, withCost = false, like } = {}) {
  const costSaved = withCost && part.cost > 0;
  const body = {
    name: partName(part.name),
    specialPart: {
      required_qty: part.quantity,
      order_link: part.link,
      order_notes: orderNotes(part, { staffName, costSaved }),
    },
  };
  if (costSaved) body.invIdx = stockRecord(part, like);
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

// Staff can pick another colour or size on the page while the panel is open.
export const sameListing = (a, b) => a.link === b.link && JSON.stringify(a.options) === JSON.stringify(b.options);

const sameText = (a, b) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

// AliExpress uses one product number for every option, so the name must match too.
export function findDuplicate(orders, ticketId, part) {
  const key = productKey(part.link);
  return orders.find((o) => {
    if (Number(o.ticket_id) !== Number(ticketId)) return false;
    const sameProduct = key && productKey(o.order_link) === key;
    return sameProduct && (key.startsWith('amazon:') || sameText(o.name, partName(part.name)));
  });
}
