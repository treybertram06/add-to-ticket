// These pages are hand-made from the element names the shops use. They prove
// the reader's logic, not that the live sites still look like this.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

new Function(readFileSync(new URL('../src/readers.js', import.meta.url), 'utf8'))();
const { find, read } = globalThis.AddToTicketReaders;
const page = (name) => new JSDOM(readFileSync(new URL(`./pages/${name}.html`, import.meta.url), 'utf8')).window.document;

test('reads an Amazon listing', () => {
  const part = read(page('amazon'), 'https://www.amazon.ca/Some-Battery/dp/B0PARENT12/ref=sr_1_1?keywords=x');
  assert.match(part.title, /^Battery for iPhone 13 Mini, 3000mAh/);
  assert.equal(part.link, 'https://www.amazon.ca/dp/B0CHILD123'); // the chosen option, not the parent
  assert.equal(part.price, 'CAD $24.99'); // not the crossed-out price
  assert.deepEqual(part.options, [{ name: 'Colour', value: 'Black' }]);
  assert.equal(part.quantity, 2);
});

test('reads an AliExpress listing', () => {
  const part = read(page('aliexpress'), 'https://www.aliexpress.com/item/1005006001.html?spm=a2g0o');
  assert.match(part.title, /^OLED Display For Samsung/);
  assert.equal(part.link, 'https://www.aliexpress.com/item/1005006001.html');
  assert.equal(part.price, 'C$185.40');
  assert.deepEqual(part.options, [{ name: 'Color', value: 'With Frame Black' }]);
});

test('leaves blanks when a page has changed', () => {
  const part = read(new JSDOM('<p>redesign</p>').window.document, 'https://www.amazon.com/dp/B0PARENT12');
  assert.deepEqual([part.title, part.price, part.options, part.quantity], ['', '', [], 1]);
  assert.equal(part.link, 'https://www.amazon.com/dp/B0PARENT12');
});

test('only product pages count as listings', () => {
  assert.ok(find('https://www.amazon.ca/gp/product/B0PARENT12'));
  assert.ok(!find('https://www.amazon.ca/s?k=iphone'));
  assert.ok(!find('https://www.aliexpress.com/w/wholesale-lcd.html'));
  assert.ok(!find('https://www.notamazon.ca/dp/B0PARENT12'));
});
