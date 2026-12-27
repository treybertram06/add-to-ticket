import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '../src/repairdesk.js';
import { findDuplicate, orderNotes, productKey, requestBody, sameListing, shortTitle, suggestedName } from '../src/part.js';
import { attachBody, attachProblem, newlyAttached, ticketChanges } from '../src/attach.js';
import { guessCurrency, readPrice } from '../src/money.js';
import { remoteQueries, searchLocal } from '../src/tickets.js';
import { TICKETS } from './tickets.js';

const reply = (status, body) => new Response(JSON.stringify(body), { status });
const clientWith = (fetch) => createClient({ getToken: async () => 'secret', fetch });
const part = {
  site: 'amazon', name: 'iPhone 13 battery', title: 'iPhone 13 battery', link: 'https://www.amazon.ca/dp/B0ABCDEFGH',
  price: 'CAD $24.99', cost: 24.99, quantity: 2, options: [{ name: 'Color Name', value: 'Black' }],
};

test('sends the documented special part request', async () => {
  let seen;
  const client = clientWith(async (url, init) => {
    seen = { url, init };
    return reply(201, { statusCode: 201, data: { id: 1, item_no: '55', name: 'x' } });
  });
  const saved = await client.addSpecialPart(10070, requestBody(part, { supplierId: '12', staffName: 'Sam' }));
  assert.equal(saved.item_no, '55');
  assert.equal(seen.url, 'https://api.repairdesk.co/api/web/v2/tickets/10070/special-parts');
  assert.equal(seen.init.headers.Authorization, 'Bearer secret');
  assert.deepEqual(JSON.parse(seen.init.body), {
    name: 'iPhone 13 battery',
    vendor: 12,
    specialPart: {
      required_qty: 2,
      order_link: 'https://www.amazon.ca/dp/B0ABCDEFGH',
      order_notes: 'Color: Black | Unit cost: 24.99 | Added by Sam',
    },
  });
});

test('explains each kind of failure', async () => {
  const code = async (res) => clientWith(async () => res()).suppliers().then(() => 'ok', (e) => e.code);
  assert.equal(await code(() => reply(401, {})), 'bad_token');
  assert.equal(await code(() => reply(200, { success: false, statusCode: 401 })), 'bad_token'); // v1 style
  assert.equal(await code(() => reply(403, {})), 'forbidden');
  assert.equal(await code(() => reply(429, {})), 'busy');
  assert.equal(await code(() => reply(504, {})), 'down');
  assert.equal(await code(() => { throw new TypeError('offline'); }), 'down');
  const rejected = clientWith(async () => reply(400, { message: 'Validation failed', errors: { name: ['name is required'] } }));
  await assert.rejects(rejected.suppliers(), /name is required/);
});

test('reads ticket pages until the last one, up to the limit', async () => {
  const pages = [];
  const client = clientWith(async (url) => {
    const u = new URL(url);
    pages.push([u.searchParams.get('page'), u.searchParams.getAll('status[]')]);
    return reply(200, { data: { records: [{ id: pages.length }], lastPage: 3 } });
  });
  assert.equal((await client.listTickets({ 'status[]': ['Waiting for Parts', 'Pending'] }, 2)).length, 2);
  assert.deepEqual(pages, [['1', ['Waiting for Parts', 'Pending']], ['2', ['Waiting for Parts', 'Pending']]]);
});

test('finds a part that is already on the ticket', () => {
  const order = { ticket_id: 5, name: 'Old name', order_link: 'https://www.amazon.ca/Some-Title/dp/B0ABCDEFGH?ref=x' };
  assert.equal(findDuplicate([order], 5, part), order);
  assert.equal(findDuplicate([order], 6, part), undefined);
  const ali = { ...part, link: 'https://www.aliexpress.com/item/1005001.html', name: 'Screen (Black)' };
  const same = { ticket_id: 5, name: 'Screen (White)', order_link: ali.link };
  assert.equal(findDuplicate([same], 5, ali), undefined); // another option of the same listing
  assert.equal(findDuplicate([{ ...same, name: 'screen (black)' }], 5, ali)?.ticket_id, 5);
  assert.equal(findDuplicate([{ ticket_id: 5, name: 'x', order_link: null }], 5, part), undefined);
  assert.equal(productKey('https://fr.aliexpress.com/item/1005001.html?x=1'), 'aliexpress:1005001');
});

test('shortens long titles and adds the option once', () => {
  const long = 'Battery for iPhone 13 Mini, 3000mAh High Capacity Replacement, with Full Repair Tool Kit and Adhesive Strips, 2 Year Warranty';
  assert.ok(shortTitle(long).length <= 90);
  assert.ok(shortTitle(long).startsWith('Battery for iPhone 13 Mini'));
  assert.equal(suggestedName({ title: 'Back glass', options: [{ value: 'Black' }] }), 'Back glass (Black)');
  assert.equal(suggestedName({ title: 'Black back glass', options: [{ value: 'Black' }] }), 'Black back glass');
  assert.equal(orderNotes({ options: [], price: '', quantity: 1 }), '');
});

test('searches by phone, name, number and device', () => {
  const one = (q) => searchLocal(TICKETS, q).map((t) => t.number);
  assert.deepEqual(one('6045550101'), ['T-1039']);
  assert.deepEqual(one('(604) 555-0101'), ['T-1039']);
  assert.deepEqual(one('customer2@'), ['T-1039']);
  assert.deepEqual(one('t-1027'), ['T-1027']);
  assert.deepEqual(one('1027'), ['T-1027']);
  assert.deepEqual(one('ipad air'), ['T-1040']);
});

test('asks RepairDesk for the spellings phone numbers are saved in', () => {
  assert.deepEqual(remoteQueries('+1 604 555 0143'), [
    { customer_mobile: '6045550143' }, { customer_mobile: '604 555 0143' }, { customer_mobile: '604-555-0143' },
  ]);
  assert.deepEqual(remoteQueries('T-1027'), [{ order_id: '1027' }]);
  assert.deepEqual(remoteQueries('Sam Lee'), [{ customer_name: 'Sam Lee' }]);
  assert.deepEqual(remoteQueries('a'), []);
});

test('works out statuses from tickets when the older API refuses', async () => {
  const client = clientWith(async (url) =>
    url.includes('/v1/')
      ? reply(200, { success: false, statusCode: 401 })
      : reply(200, { data: { records: [{ status_list: ['Waiting for Parts'] }, { status_list: ['Repaired & Collected'] }], lastPage: 1 } }),
  );
  assert.deepEqual(await client.statuses(), [
    { name: 'Waiting for Parts', type: 'Open' },
    { name: 'Repaired & Collected', type: 'Closed' },
  ]);
});

test('sends the unit cost with the full stock record the API asks for', () => {
  const body = requestBody(part, { withCost: true, taxClass: 5 });
  const required = ['minimum_price', 'retail_price', 'cost_price', 'sale_price', 'in_stock', 'tax_class', 'tax_class_2', 'stock_warning',
    'reorder_level', 'valuation_method', 'inv_adj_create_id', 'average_job_time', 'required_qty', 'is_line_commission', 'tax_code_avalara', 'notes'];
  assert.deepEqual(Object.keys(body.invIdx).sort(), required.sort());
  assert.deepEqual([body.invIdx.cost_price, body.invIdx.retail_price, body.invIdx.tax_class, body.invIdx.tax_class_2], [24.99, 0, 5, 0]);
  assert.equal(body.specialPart.order_notes, 'Color: Black');
  assert.equal(requestBody({ ...part, cost: 0, foreignPrice: 'US $9.00' }, { withCost: true }).invIdx, undefined);
  assert.equal(orderNotes({ ...part, foreignPrice: 'US $9.00' }, { costSaved: true }), 'Color: Black | Listed at US $9.00');
});

test('reads prices in the ways shops write them', () => {
  const read = (s) => { const p = readPrice(s); return p && [p.amount, p.currency]; };
  assert.deepEqual(read('CAD $21.35'), [21.35, 'CAD']);
  assert.deepEqual(read('C$1,185.40'), [1185.4, 'CAD']);
  assert.deepEqual(read('US $9'), [9, 'USD']);
  assert.deepEqual(read('1.234,56 €'), [1234.56, 'EUR']);
  assert.deepEqual(read('£1,250'), [1250, 'GBP']);
  assert.deepEqual(read('AU$5.5'), [5.5, 'AUD']);
  assert.equal(readPrice(''), null);
  assert.equal(guessCurrency('America/Vancouver'), 'CAD');
  assert.equal(guessCurrency('America/Chicago'), 'USD');
});

test('notices when another option was picked', () => {
  assert.ok(sameListing(part, { ...part, price: 'CAD $1.00' }));
  assert.ok(!sameListing(part, { ...part, options: [{ name: 'Color Name', value: 'White' }] }));
  assert.ok(!sameListing(part, { ...part, link: 'https://www.amazon.ca/dp/B0OTHER123' }));
});

function ticketPair() {
  const plain = (subtotal, tax, total) => ({ subtotal_without_symbol: subtotal, discount_without_symbol: '0.00', total_tax_without_symbol: tax, total_without_symbol: total });
  const line = (id, name, more) => ({
    id: String(id), name, item_type: 3, repairProdItems: [{ id: '900', name }], price: '130.00', gst: '9.10', line_discount: '0.00', quantity: '1',
    taxclass: { id: 4 }, tax_inclusive: 0, is_labor_category: 1, deviceCategory: 60, PostPreCategory: 60, parts: [], ...more,
  });
  const v1 = {
    summary: { id: 9, order_id: 'T-9', total: '$1,275.60', ...plain('1130.00', '145.60', '1275.60'), invoice: { isInvoice: false, amount_paid: '', payments: [] }, deposit_invoice: { isLinked: false } },
    devices: [
      line(501, 'Battery'),
      line(502, 'Screen', { price: '1000.00', deviceCategory: null, PostPreCategory: null, taxclass: { id: 0 }, repairProdItems: [{ id: '901', name: 'A' }, { id: '902', name: 'B' }], parts: [{ crossId: '1', name: 'Glue', quantity: 1, status: 'Used' }] }),
    ],
  };
  const v2 = { customer_id: 44, rush_job: 1, items: [{ id: 501, product_id: 0 }, { id: 502, product_id: 77 }] };
  return { v1, v2 };
}

test('attaches a part by sending one repair, without fields it can only guess', () => {
  const { v1, v2 } = ticketPair();
  assert.equal(attachProblem(v1, v2, 502), null);
  const body = attachBody(v1, v2, 502, { ...part, name: 'Glass & <b>glue</b>', cost: 5, quantity: 2 }, { supplier: { id: 7, name: 'Amazon' }, now: new Date(2026, 0, 2, 3, 4, 5) });
  assert.deepEqual(body.summary, { id: 9, ticket_id: 9, order_id: 'T-9', subtotal: 1130, discount: 0, total_tax: 145.6, total: 1275.6, customer_id: 44 });
  assert.equal(body.ticketInv.length, 1);
  const { ticketInvParts, ...line } = body.ticketInv[0];
  assert.deepEqual(line, {
    id: 502, product_id: 77, name: 'Screen', prod_type: 3, quantity: 1, price: 1000, gst: 9.1, line_discount: 0, cart_id: 9,
    repair_prod_id: '901,902', repairProblems: [{ id: 901, name: 'A' }, { id: 902, name: 'B' }], is_labor_category: 1,
  });
  assert.equal(ticketInvParts.length, 1);
  assert.deepEqual(
    ticketInvParts[0],
    { name: 'Glass and b glue /b', quantity: 2, cost_price: 5, price: 5, retail_price: 0, orderLink: part.link, orderNotes: 'Color: Black', supplier: 'Amazon', vendor_id: 7,
      orderDate: '2026-01-02 03:04:05', is_special: 1, prod_type: 10, status: 'Pending', product_id: 0, special_part_id: 0 },
  );
  const first = attachBody(v1, v2, 501, part).ticketInv[0];
  assert.deepEqual([first.taxclass, first.category_id, first.PostPreCategory, 'supplier' in first.ticketInvParts[0]], [4, 60, 60, false]);
});

test('leaves tickets alone that it does not understand', () => {
  const problem = (change, lineId = 501) => {
    const { v1, v2 } = ticketPair();
    change(v1, v2);
    return attachProblem(v1, v2, lineId) ?? '';
  };
  assert.match(problem(() => {}, 999), /not be found/);
  assert.match(problem((v1) => { v1.devices[0].item_type = 0; }), /not a repair/);
  const invoiced = (due) => (v1) => { v1.summary.invoice = { isInvoice: true, id: 5, amount_due: due, amount_paid: '20.00', payments: [{ id: 1 }] }; };
  assert.equal(problem(invoiced('1255.60')), '');
  assert.match(problem(invoiced('0.00')), /paid in full/);
  assert.match(problem(invoiced('')), /paid in full/);
  assert.match(problem((v1) => { v1.devices[0].network = { name: 'Rogers' }; }), /network/);
  assert.equal(problem((v1) => { v1.devices[0].network = { name: '' }; }), '');
  assert.match(problem((v1) => { v1.summary.deposit_invoice.isLinked = true; }), /deposit/);
  assert.match(problem((v1) => { v1.devices[1].tax_inclusive = 1; }), /tax included/);
  assert.match(problem((v1) => { v1.summary.total_without_symbol = '1200.00'; }), /add up/);
  assert.match(problem((v1) => { delete v1.summary.total_without_symbol; }), /add up/);
  assert.match(problem((v1) => { delete v1.devices[0].gst; }), /price/);
  assert.match(problem((v1) => { v1.devices[0].custom_fields = [{ name: 'Shelf', value: 'B2' }]; }), /custom fields/);
  assert.equal(problem((v1) => { v1.devices[0].custom_fields = [{ name: 'Shelf', value: '' }]; }), '');
});

test('finds the attached part and notices anything else that changed', () => {
  const before = ticketPair().v1;
  const after = structuredClone(before);
  after.devices[1].parts.push({ crossId: '2', name: 'Glue', quantity: 1, status: 'Pending' });
  assert.equal(newlyAttached(before, after, 501, 'Glue'), null);
  assert.equal(newlyAttached(before, before, 502, 'Glue'), null);
  const added = newlyAttached(before, after, 502, 'glue ');
  assert.equal(added.crossId, '2');
  assert.deepEqual(ticketChanges(before, after, added), []);

  after.summary.total = '$0.00';
  after.summary.invoice.amount_paid = '5.00';
  after.devices[0].price = '0.00';
  after.devices[0].repairProdItems = [];
  after.devices[1].parts.shift();
  assert.deepEqual(ticketChanges(before, after, added), [
    'Total was $1,275.60, now $0.00',
    'The invoice or its payments',
    'Battery: repairs was 900, now empty',
    'Battery: price was 130.00, now 0.00',
    'Screen: other parts was Glue x1 Used, now empty',
  ]);
  after.devices.pop();
  assert.ok(ticketChanges(before, after, null).includes('Repair "Screen" is gone'));
});
