// Adds a part under Attached Parts, the way RepairDesk's own ticket page does it:
// one update of the repair that creates the part, its special order and the link
// between them. RepairDesk doesn't document this, so the rules here come from
// testing on a live test ticket:
//
// - The line needs prod_type 3 and its linked repairs. Without them RepairDesk
//   answers "saved" but drops the part and clears the link.
// - Never send ticketInvParts empty or leave it out, or every part on that repair
//   is deleted. Parts and repairs that are not mentioned stay as they are.
// - Fields that are left out stay as they are, so send only what is needed. A rush
//   flag or second tax sent with a guessed value would overwrite the real one.
// - An error can still save part of the request, so always compare afterwards.
import { orderNotes, partName } from './part.js';

const REPAIR = 3;
const lineOf = (ticket, lineId) => ticket?.devices?.find((d) => Number(d.id) === Number(lineId));
const text = (v) => String(v ?? '').trim();
const same = (a, b) => text(a).toLowerCase() === text(b).toLowerCase();

const money = (summary, key) => Number(summary[`${key}_without_symbol`] ?? NaN);

// Why this repair can't take the part safely, or null when it can. `v1` and `v2` are
// the same ticket from both versions of the API; neither has everything.
export function attachProblem(v1, v2, lineId) {
  const line = lineOf(v1, lineId);
  const item = v2?.items?.find((i) => Number(i.id) === Number(lineId));
  if (!line || !item) return 'The repair could not be found on the ticket.';
  if (Number(line.item_type) !== REPAIR) return 'That line of the ticket is not a repair.';
  if (!Array.isArray(line.parts)) return 'RepairDesk did not list the parts on the repair.';
  if ((line.custom_fields ?? []).some((f) => text(f?.value))) return 'The repair has custom fields filled in.';
  if (text(line.network?.name)) return 'The repair has a network filled in.'; // The update may clear it.
  // An invoice that still has money owing is fine. The other two are untested.
  const { invoice, deposit_invoice: deposit } = v1.summary;
  if (deposit?.isLinked || deposit?.payments?.length) return 'The ticket has a deposit.';
  if ((invoice?.isInvoice || invoice?.payments?.length) && !(Number(invoice.amount_due) > 0)) return 'The invoice is already paid in full.';
  if (v1.devices.some((d) => Number(d.tax_inclusive))) return 'The ticket has prices with tax included.';
  const [subtotal, discount, tax, total] = ['subtotal', 'discount', 'total_tax', 'total'].map((k) => money(v1.summary, k));
  // The totals are sent back, so they have to be understood first.
  if (!(Math.abs(subtotal - discount + tax - total) < 0.02)) return 'The totals of the ticket do not add up as expected.';
  if (![line.price, line.gst, line.line_discount, line.quantity].every((v) => Number.isFinite(Number(v)))) return 'The price of the repair could not be read.';
  return null;
}

const localTime = (d) => {
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
};

// Call attachProblem first.
export function attachBody(v1, v2, lineId, part, { supplier, staffName, now = new Date() } = {}) {
  const { summary } = v1;
  const line = lineOf(v1, lineId);
  const item = v2.items.find((i) => Number(i.id) === Number(lineId));
  const repairs = (line.repairProdItems ?? []).filter((r) => Number(r.id));
  const taxclass = Number(line.taxclass?.id);
  return {
    summary: {
      id: Number(summary.id),
      ticket_id: Number(summary.id),
      order_id: summary.order_id,
      subtotal: money(summary, 'subtotal'),
      discount: money(summary, 'discount'),
      total_tax: money(summary, 'total_tax'),
      total: money(summary, 'total'),
      customer_id: Number(v2.customer_id),
    },
    ticketInv: [
      {
        id: Number(line.id),
        product_id: Number(item.product_id) || 0,
        name: line.name,
        prod_type: REPAIR,
        quantity: Number(line.quantity),
        price: Number(line.price),
        gst: Number(line.gst),
        ...(taxclass && { taxclass }), // Sending an empty one would clear it.
        line_discount: Number(line.line_discount),
        cart_id: Number(summary.id),
        repair_prod_id: repairs.map((r) => r.id).join(','),
        repairProblems: repairs.map((r) => ({ id: Number(r.id), name: r.name })),
        ...(line.deviceCategory && { category_id: Number(line.deviceCategory) }),
        ...(line.PostPreCategory && { PostPreCategory: Number(line.PostPreCategory) }),
        is_labor_category: Number(line.is_labor_category) || 0,
        ticketInvParts: [
          {
            name: partName(part.name),
            quantity: part.quantity,
            cost_price: part.cost,
            price: part.cost, // What the shop pays. The customer's price is retail_price.
            retail_price: 0,
            orderLink: part.link,
            orderNotes: orderNotes(part, { staffName, costSaved: part.cost > 0 }),
            ...(supplier && { supplier: supplier.name, vendor_id: Number(supplier.id) }),
            orderDate: localTime(now),
            is_special: 1,
            prod_type: 10,
            status: 'Pending',
            product_id: 0,
            special_part_id: 0,
          },
        ],
      },
    ],
  };
}

const partIds = (ticket, lineId) => new Set((lineOf(ticket, lineId)?.parts ?? []).map((p) => String(p.crossId)));

// The attached part that wasn't there before, if any.
export function newlyAttached(before, after, lineId, name) {
  const had = partIds(before, lineId);
  return lineOf(after, lineId)?.parts?.find((p) => !had.has(String(p.crossId)) && same(p.name, partName(name))) ?? null;
}

const SUMMARY = { Subtotal: 'subtotal', Discount: 'discount', Tax: 'total_tax', Total: 'total' };
const billing = (invoice) => (invoice ? JSON.stringify([invoice.id, invoice.amount_due, invoice.amount_paid, invoice.payments]) : '');
const LINE = {
  name: (d) => d.name,
  repairs: (d) => (d.repairProdItems ?? []).map((r) => r.id).join(','),
  category: (d) => d.deviceCategoryName ?? d.deviceCategory,
  device: (d) => d.device?.name,
  status: (d) => d.status?.name,
  price: (d) => d.price,
  tax: (d) => d.gst,
  'tax class': (d) => Number(d.taxclass?.id) || '',
  discount: (d) => d.line_discount,
  quantity: (d) => d.quantity,
  'due date': (d) => d.due_on,
  technician: (d) => d.assigned_to?.fullname,
  network: (d) => d.network?.name,
  IMEI: (d) => d.imei,
  serial: (d) => d.serial,
  passcode: (d) => d.security_code,
  warranty: (d) => `${d.warranty || ''} ${d.warranty_timeframe || ''}`,
  location: (d) => d.device_location?.name,
  notes: (d) => d.additional_notes,
  'task type': (d) => d.task_type?.name,
  'pre-repair checks': (d) => JSON.stringify(d.PreConditions ?? []),
  'post-repair checks': (d) => JSON.stringify(d.PostConditions ?? []),
  'supplied items': (d) => JSON.stringify(d.suplied ?? []),
  'custom fields': (d) => JSON.stringify(d.custom_fields ?? []),
};

// Everything that differs apart from `added`, the newly attached part, in plain words.
export function ticketChanges(before, after, added) {
  const changes = [];
  const compare = (label, a, b) => {
    if (!same(a, b)) changes.push(`${label} was ${text(a) || 'empty'}, now ${text(b) || 'empty'}`);
  };
  for (const [label, key] of Object.entries(SUMMARY)) compare(label, before.summary[key], after.summary[key]);
  if (billing(before.summary.invoice) !== billing(after.summary.invoice)) changes.push('The invoice or its payments');
  if (billing(before.summary.deposit_invoice) !== billing(after.summary.deposit_invoice)) changes.push('The deposit');
  compare('Number of repairs', before.devices.length, after.devices.length);
  for (const old of before.devices) {
    const now = lineOf(after, old.id);
    if (!now) {
      changes.push(`Repair "${old.name}" is gone`);
      continue;
    }
    for (const [label, read] of Object.entries(LINE)) compare(`${old.name}: ${label}`, read(old), read(now));
    const others = (d) => (d.parts ?? []).filter((p) => p !== added).map((p) => `${p.name} x${p.quantity} ${p.status ?? ''}`.trim()).sort().join(', ');
    compare(`${old.name}: other parts`, others(old), others(now));
  }
  return changes;
}
