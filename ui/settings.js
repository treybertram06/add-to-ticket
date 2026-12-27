import { api } from '../src/platform.js';
import { CURRENCIES } from '../src/money.js';

const $ = (id) => document.getElementById(id);
const SITES = ['amazon', 'aliexpress'];
const HOSTS = { origins: ['https://api.repairdesk.co/*'] };

async function ask(type, data) {
  const reply = await api.runtime.sendMessage({ type, ...data });
  if (!reply?.ok) {
    const error = new Error(reply?.message ?? 'The extension did not respond. Reload this page.');
    throw Object.assign(error, { detail: reply?.detail });
  }
  return reply.data;
}

function say(id, text, kind = '') {
  $(id).textContent = text;
  $(id).className = `message ${kind}`;
  $(id).hidden = !text;
}

function fill(lists, settings) {
  const chosen = settings.openStatuses?.length ? settings.openStatuses : lists.openStatuses;
  $('statuses').querySelectorAll('label').forEach((el) => el.remove());
  // Chosen ones first, in ranking order, then the rest.
  const names = lists.statuses.map((s) => s.name);
  for (const name of [...chosen.filter((n) => names.includes(n)), ...names.filter((n) => !chosen.includes(n))]) {
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = name;
    box.checked = chosen.includes(name);
    label.append(box, name);
    $('statuses').append(label);
  }
  for (const site of SITES) {
    const guess = lists.suppliers.find((s) => s.name.toLowerCase().replace(/[^a-z]/g, '').includes(site))?.id ?? '';
    const saved = settings.suppliers[site];
    $(`supplier-${site}`).replaceChildren(
      new Option('No supplier', ''),
      ...lists.suppliers.map((s) => new Option(s.name, s.id)),
    );
    $(`supplier-${site}`).value = String(saved ?? guess);
  }
  $('currency').replaceChildren(...CURRENCIES.map((c) => new Option(c, c)));
  $('currency').value = settings.currency;
  $('attach').checked = settings.attachParts;
  $('staff').value = settings.staffName;
  $('address').value = settings.address;
  $('shop').hidden = false;
}

const readForm = () => ({
  openStatuses: [...$('statuses').querySelectorAll('input:checked')].map((b) => b.value),
  suppliers: Object.fromEntries(SITES.map((s) => [s, $(`supplier-${s}`).value])),
  currency: $('currency').value,
  attachParts: $('attach').checked,
  staffName: $('staff').value.trim(),
  address: $('address').value.trim(),
});

function setSaved(on) {
  $('saved-token').hidden = !on;
  $('steps').hidden = on;
  document.querySelector('label[for="token"]').textContent = on ? 'Replace the saved token' : 'API token';
  if (!on) $('shop').hidden = true;
}

async function check() {
  $('check').disabled = true;
  say('token-message', 'Checking the token with RepairDesk…');
  try {
    await ask('checkToken');
    const { settings } = await ask('status');
    fill(await ask('lists'), settings);
    // Keep the suggested choices, so the button works before anyone presses Save.
    if (!settings.openStatuses) await ask('saveSettings', { settings: readForm() });
    say('token-message', 'The token works. You can add parts from Amazon and AliExpress.');
  } catch (error) {
    $('shop').hidden = true;
    say('token-message', error.detail ? `${error.message} (RepairDesk: ${error.detail})` : error.message, 'bad');
  } finally {
    $('check').disabled = false;
  }
}

// Firefox lets people switch off site access, and the request must follow a click.
async function allowed() {
  const ok = await api.permissions.request(HOSTS).catch(() => true);
  if (!ok) say('token-message', 'The extension needs permission to reach RepairDesk.', 'bad');
  return ok;
}

$('token-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const access = allowed();
  try {
    await ask('saveToken', { token: $('token').value });
  } catch (error) {
    return say('token-message', error.message, 'bad');
  }
  $('token').value = '';
  setSaved(true);
  if (await access) await check();
});

$('check').addEventListener('click', async () => {
  if (await allowed()) await check();
});

$('shop').addEventListener('submit', async (event) => {
  event.preventDefault();
  const settings = readForm();
  if (!settings.openStatuses.length) return say('saved', 'Choose at least one status.', 'bad');
  try {
    await ask('saveSettings', { settings });
    say('saved', 'Saved.');
  } catch (error) {
    say('saved', error.message, 'bad');
  }
});

$('remove').addEventListener('click', async () => {
  await ask('disconnect');
  setSaved(false);
  say('token-message', 'Removed. The token is gone from this browser. Delete it in RepairDesk too if you no longer need it.');
});

const { connected } = await ask('status');
setSaved(connected);
if (connected) await check();
