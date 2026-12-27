import test from 'node:test';
import assert from 'node:assert/strict';
import { rankTickets, readModels, readRepairs } from '../src/match.js';
import { TICKETS, NOW } from './tickets.js';

const statusOrder = ['Waiting for Parts', 'In Progress', 'Pending'];
const rank = (title, ...options) =>
  rankTickets(TICKETS, { title, options: options.map((value) => ({ value })) }, { statusOrder, now: NOW }).map((t) => t.number);
const models = (text) => Object.values(readModels(text).models).flatMap((s) => [...s]).sort();

test('reads every model a listing names', () => {
  assert.deepEqual(models('Battery for iPhone 13 Mini/13/13 Pro Max'), ['iphone 13', 'iphone 13 mini', 'iphone 13 promax']);
  assert.deepEqual(models('Screen for iPhone 12 and 12 Pro 6.1 inch'), ['iphone 12', 'iphone 12 pro']);
  assert.deepEqual(models('for Samsung Galaxy S22 S22+ S22 Ultra'), ['galaxy s22', 'galaxy s22 plus', 'galaxy s22 ultra']);
  assert.deepEqual(models('S23FE'), ['galaxy s23 fe']);
  assert.deepEqual(models('LCD for iPad Air 4/5'), ['ipad air 4', 'ipad air 5']);
  assert.deepEqual(models('iPad 10th Generation 2022'), ['ipad 10']);
  assert.deepEqual(models('Google Pixel 6 Pro'), ['pixel 6 pro']);
  assert.deepEqual(models('Galaxy Note 20 Ultra'), ['galaxy note20 ultra']);
});

test('quantities and sizes are not models', () => {
  assert.deepEqual(models('Screws for iPhone 13 10 pcs'), ['iphone 13']);
  assert.deepEqual(models('iPhone 2 pack screen protector'), []);
});

test('reads repairs, including misspellings', () => {
  assert.deepEqual([...readRepairs('LCD Screen Replacment')], ['screen']);
  assert.deepEqual([...readRepairs('Xo7 Screen Replacement')], ['screen']);
  assert.deepEqual([...readRepairs('Back Battery Cover for S24')], ['back glass']);
  assert.deepEqual([...readRepairs('Charging Port Replacement, Battery')].sort(), ['battery', 'charging port']);
});

test('puts the right ticket first when device and repair agree', () => {
  assert.equal(rank('Ampsentrix Battery for iPhone 13 Mini 2406mAh')[0], 'T-1029');
  assert.equal(rank('for Samsung Galaxy S23 Ultra Screen Replacement OLED S918')[0], 'T-1039');
  assert.equal(rank('HDMI Port Socket Connector for PS5 Console, 3 Pack')[0], 'T-1027');
  assert.equal(rank('Back Glass Cover for Samsung Galaxy S24 5G')[0], 'T-1023');
  assert.equal(rank('OLED Display for Samsung Galaxy S23 FE with Frame')[0], 'T-1024');
  assert.equal(rank('Laptop Battery for HP 15-fc0 15-fc0008ca Series')[0], 'T-1032');
  assert.equal(rank('Battery for Garmin Drive Assist 51 GPS')[0], 'T-1034');
  assert.equal(rank('Battery for Dell XPS 15 9575 Precision 5530')[0], 'T-1011');
  assert.equal(rank('A1932 A2337 Battery for MacBook Air 13 inch 2018-2020')[0], 'T-1013');
  assert.equal(rank('Battery for Apple Watch Series 7 45mm')[0], 'T-1038');
});

test('other sizes of the same phone are left out', () => {
  assert.ok(!rank('Battery for iPhone 13').includes('T-1029'));
  assert.ok(!rank('Back glass for iPhone 16 Pro').includes('T-1026'));
  assert.ok(!rank('Screen for Samsung Galaxy S23').includes('T-1039'));
});

test('the chosen option outranks the other models in the title', () => {
  const title = 'Back Glass for iPhone 16 / 16 Pro / 16 Pro Max';
  assert.equal(rank(title, 'For iPhone 16 Pro')[0], 'T-1009');
  assert.equal(rank(title, 'For iPhone 16')[0], 'T-1026');
});

test('a diagnostic ticket still shows when the device agrees', () => {
  assert.ok(rank('Screen for Samsung Galaxy S23 Ultra').includes('T-1012'));
});

test('nothing is suggested for an unrelated product', () => {
  assert.deepEqual(rank('Stainless Steel Garlic Press'), []);
});

test('sharing only a repair is not enough when the listing names a device', () => {
  assert.deepEqual(rank('Battery for iPhone 13 Mini').length, 2);
});

test('matches on shared words when the ticket has no device', () => {
  const beats = 'Studio 3.0 A1914 Wireless Top Headband Replacement Parts Accessories Headband Repair Kit Also Compatible with Studio 2 Wired/Wireless (B0500/B0501) (Shadow Grey)';
  assert.deepEqual(rank(beats, 'Ombre Grey'), ['T-1006']);
  assert.equal(rank('Charging Port Board for JBL Charge 5 Speaker')[0], 'T-1005');
  assert.equal(rank('Back Glass for iPhone 12 6.1')[0], 'T-1004');
  assert.ok(!rank('Headband for Sony WH-1000XM4').includes('T-1005'));
});

test('a bare repair name is not a device', () => {
  const now = NOW;
  const line = (device, repair) => ({ device, repair, status: 'In Progress' });
  const ticket = (number, ...lines) => ({ number, created: '2026-12-20', lines });
  const part = { title: 'Battery for iPhone 13 Mini', options: [] };
  assert.deepEqual(rankTickets([ticket('T-1', line('', 'Battery Replacement'))], part, { now }), []);
  // A line that does not match must not hide one that does.
  const two = ticket('T-2', line('', 'Battery Replacement'), line('iPhone 13 Mini', 'Diagnostic'));
  two.lines.forEach((l, i) => (l.id = i + 1));
  assert.deepEqual(rankTickets([two], part, { now }).map((t) => [t.number, t.match.lineId]), [['T-2', 2]]);
});
