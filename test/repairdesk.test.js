import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '../src/repairdesk.js';
import { findDuplicate, orderNotes, productKey, requestBody, sameListing, shortTitle, suggestedName } from '../src/part.js';
import { attachBody, countAttached, ticketChanges } from '../src/attach.js';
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
  const saved = await client.addSpecialPart(10070, requestBody(part, { supplierId: '12', staffName: 'Sam', lineId: 501 }));
  assert.equal(saved.item_no, '55');
  assert.equal(seen.url, 'https://api.repairdesk.co/api/web/v2/tickets/10070/special-parts');
  assert.equal(seen.init.headers.Authorization, 'Bearer secret');
  assert.deepEqual(JSON.parse(seen.init.body), {
    name: 'iPhone 13 battery',
    vendor: 12,
    specialPart: {
      required_qty: 2,
      repair_ref: 501,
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
  const body = requestBody(part, { withCost: true, like: { tax_class: 5, tax_class_2: null, valuation_method: 2, stock_warning: null } });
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

test('attaches a part and notices anything else that changed', () => {
  const ticket = {
    summary: { id: '9', total: '$145.60' },
    devices: [
      { id: '501', name: 'Battery', device: { id: '' }, price: '130.00', status: { name: 'Pending' }, parts: [] },
      { id: '502', name: 'Screen', device: { id: '7' }, price: '90.00', parts: [{ name: 'Glue', quantity: '1' }] },
    ],
  };
  const order = { id: 3, product_id: 77, name: 'New battery' };
  const body = attachBody(ticket, 501, order, 2);
  assert.deepEqual(body.summary, { id: 9 });
  assert.deepEqual(body.devices.map((d) => [d.id, d.name, d.device, d.Parts[0].product_id, d.Parts[0].quantity]), [[501, 'Battery', 0, 77, 2]]);

  const after = structuredClone(ticket);
  after.devices[0].parts.push({ name: 'New battery', quantity: '2' });
  assert.equal(countAttached(after, 501, 'new battery '), 1);
  assert.equal(countAttached(after, 999, 'New battery'), null);
  assert.deepEqual(ticketChanges(ticket, after, 501, order.name), []);

  after.summary.total = '$0.00';
  after.devices[0].price = '0.00';
  after.devices[1].parts = [];
  assert.deepEqual(ticketChanges(ticket, after, 501, order.name), [
    'Total was $145.60, now $0.00',
    'Battery: price was 130.00, now 0.00',
    'Screen: other parts was Glue x1, now empty',
  ]);
  after.devices.pop();
  assert.ok(ticketChanges(ticket, after, 501, order.name).includes('Repair "Screen" is gone'));
});
