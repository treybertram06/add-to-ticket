import { api } from '../src/platform.js';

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
  $('staff').value = settings.staffName;
  $('address').value = settings.address;
  $('shop').hidden = false;
}

const readForm = () => ({
  openStatuses: [...$('statuses').querySelectorAll('input:checked')].map((b) => b.value),
  suppliers: Object.fromEntries(SITES.map((s) => [s, $(`supplier-${s}`).value])),
  staffName: $('staff').value.trim(),
  address: $('address').value.trim(),
});

function setConnected(on) {
  $('connected').hidden = !on;
  $('disconnect').hidden = !on;
  $('steps').hidden = on;
  document.querySelector('label[for="token"]').textContent = on ? 'Replace the token' : 'API token';
}

$('token-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter ?? $('token-form').querySelector('button');
  // Firefox lets people switch off site access, and the request must follow a click.
  const allowed = await api.permissions.request(HOSTS).catch(() => true);
  if (!allowed) return say('token-message', 'The extension needs permission to reach RepairDesk.', 'bad');
  say('token-message', 'Checking the token with RepairDesk…');
  button.disabled = true;
  try {
    const lists = await ask('connect', { token: $('token').value });
    $('token').value = '';
    setConnected(true);
    fill(lists, (await ask('status')).settings);
    await ask('saveSettings', { settings: readForm() });
    say('token-message', 'Connected. Check the choices below, then open a part on Amazon or AliExpress.');
  } catch (error) {
    say('token-message', error.detail ? `${error.message} (RepairDesk: ${error.detail})` : error.message, 'bad');
  } finally {
    button.disabled = false;
  }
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

$('disconnect').addEventListener('click', async () => {
  await ask('disconnect');
  setConnected(false);
  $('shop').hidden = true;
  say('token-message', 'Disconnected. The token is gone from this browser. Delete it in RepairDesk too if you no longer need it.');
});

const status = await ask('status');
setConnected(status.connected);
if (status.connected) {
  try {
    fill(await ask('lists'), status.settings);
  } catch (error) {
    say('token-message', error.message, 'bad');
  }
}
