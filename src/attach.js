// Puts a special order under Attached Parts. RepairDesk has no call for just that,
// so this updates the whole ticket through the older v1 API, sending as little as
// it allows. What that call does with fields left out is not documented, so the
// ticket is compared before and after.

const lineOf = (ticket, lineId) => ticket?.devices?.find((d) => Number(d.id) === Number(lineId));
const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

// `ticket` is the v1 ticket and `order` the special order that was just saved.
export function attachBody(ticket, lineId, order, quantity) {
  const line = lineOf(ticket, lineId);
  return {
    summary: { id: Number(ticket.summary.id) },
    devices: [
      {
        id: Number(line.id),
        name: line.name,
        device: Number(line.device?.id) || 0,
        // No price: the repair already holds what the customer pays.
        Parts: [{ product_id: Number(order.product_id), name: order.name, price: 0, gst: 0, quantity, is_special: 1, status: 'Pending' }],
      },
    ],
  };
}

// How many times the repair lists the part, or null when it can't be told.
export function countAttached(ticket, lineId, name) {
  const parts = lineOf(ticket, lineId)?.parts;
  return Array.isArray(parts) ? parts.filter((p) => same(p.name, name)).length : null;
}

const SUMMARY = { Subtotal: 'subtotal', Discount: 'discount', Tax: 'total_tax', Total: 'total' };
const LINE = {
  name: (d) => d.name,
  device: (d) => d.device?.name,
  status: (d) => d.status?.name,
  price: (d) => d.price,
  tax: (d) => d.gst,
  discount: (d) => d.line_discount,
  quantity: (d) => d.quantity,
  'due date': (d) => d.due_on,
  technician: (d) => d.assigned_to?.fullname,
  IMEI: (d) => d.imei,
  serial: (d) => d.serial,
  passcode: (d) => d.security_code,
  warranty: (d) => `${d.warranty ?? ''} ${d.warranty_timeframe ?? ''}`,
  location: (d) => d.device_location?.name,
  notes: (d) => d.additional_notes,
  'task type': (d) => d.task_type?.name,
  'pre-repair checks': (d) => JSON.stringify(d.PreConditions ?? []),
  'post-repair checks': (d) => JSON.stringify(d.PostConditions ?? []),
  'supplied items': (d) => JSON.stringify(d.suplied ?? []),
  'custom fields': (d) => JSON.stringify(d.custom_fields ?? []),
};

// Everything that differs apart from the newly attached part, in plain words.
export function ticketChanges(before, after, lineId, name) {
  const changes = [];
  const compare = (label, a, b) => {
    if (!same(a, b)) changes.push(`${label} was ${a || 'empty'}, now ${b || 'empty'}`);
  };
  for (const [label, key] of Object.entries(SUMMARY)) compare(label, before.summary[key], after.summary[key]);
  compare('Number of repairs', before.devices.length, after.devices.length);
  for (const old of before.devices) {
    const now = lineOf(after, old.id);
    if (!now) {
      changes.push(`Repair "${old.name}" is gone`);
      continue;
    }
    for (const [label, read] of Object.entries(LINE)) compare(`${old.name}: ${label}`, read(old), read(now));
    const others = (d) => (d.parts ?? []).filter((p) => Number(old.id) !== Number(lineId) || !same(p.name, name)).map((p) => `${p.name} x${p.quantity}`).sort().join(', ');
    compare(`${old.name}: other parts`, others(old), others(now));
  }
  return changes;
}
