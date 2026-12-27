import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '../src/repairdesk.js';
import { findDuplicate, orderNotes, productKey, requestBody, shortTitle, suggestedName } from '../src/part.js';
import { remoteQueries, searchLocal } from '../src/tickets.js';
import { TICKETS } from './tickets.js';

const reply = (status, body) => new Response(JSON.stringify(body), { status });
const clientWith = (fetch) => createClient({ getToken: async () => 'secret', fetch });
const part = {
  site: 'amazon', name: 'iPhone 13 battery', title: 'iPhone 13 battery', link: 'https://www.amazon.ca/dp/B0ABCDEFGH',
  price: 'CAD $24.99', quantity: 2, options: [{ name: 'Color', value: 'Black' }],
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
      order_notes: 'Color: Black\nPrice: CAD $24.99 each\nAdded by Sam',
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
