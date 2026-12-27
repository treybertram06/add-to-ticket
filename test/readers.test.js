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

test('links to the chosen AliExpress colour', () => {
  const html = readFileSync(new URL('./pages/aliexpress.html', import.meta.url), 'utf8');
  const url = 'https://www.aliexpress.com/item/1005006001.html';
  const linkWith = (skuPaths, extra = '') => {
    const { window } = new JSDOM(html + extra, { runScripts: 'outside-only' });
    window._d_c_ = { lifeCycleEventList: [{}, { data: { SKU: { skuPaths } } }] };
    window.eval(readFileSync(new URL('../src/aliexpress-page.js', import.meta.url), 'utf8'));
    const { link } = read(window.document, url);
    assert.equal(window.document.documentElement.dataset.addToTicketSku, undefined);
    return link;
  };
  const paths = [{ path: '14:10', skuIdStr: '12000038289584451' }, { path: '14:94', skuIdStr: '12000038289584459' }];
  assert.equal(linkWith(paths), `${url}?pdp_ext_f=%7B%22sku_id%22%3A%2212000038289584459%22%7D`);
  assert.equal(linkWith([{ path: '14:94', skuIdStr: '1"&evil' }]), url);
  assert.equal(linkWith([{ path: '14:10', skuIdStr: '12000038289584451' }]), url);
  assert.equal(linkWith(undefined), url);
  // A row without a choice leaves several matches.
  assert.equal(linkWith([{ path: '14:94;5:200', skuIdStr: '12000038289584470' }, { path: '14:94;5:201', skuIdStr: '12000038289584471' }]), url);
  // With a second row, both choices have to match, in any order. The page doesn't
  // show the third part.
  const size = '<div data-sku-col="5-200" class="sku-item--text--x sku-item--selected--x">L</div>';
  assert.equal(linkWith(paths, size), url);
  assert.match(linkWith([...paths, { path: '5:200;200007763:201336100;14:94', skuIdStr: '12000038289584470' }], size), /12000038289584470/);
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
