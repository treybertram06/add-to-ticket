import { api } from '../src/platform.js';
import { readPrice } from '../src/money.js';
import { sameListing, suggestedName } from '../src/part.js';

const $ = (id) => document.getElementById(id);
const ask = async (type, data) => {
  const reply = await api.runtime.sendMessage({ type, ...data });
  if (!reply?.ok) throw Object.assign(new Error(reply?.message ?? 'The extension was updated. Reload this page.'), { code: reply?.code });
  return reply.data;
};

// Set when the panel is in a window of its own. In the frame, the background
// already knows which tab is asking.
const givenTab = Number(new URLSearchParams(location.search).get('tab')) || null;

let part;
let settings;
let foreign = false; // The listing's price is in another currency.
let chosen = null;
let latest = 0;
let confirmDuplicate = false;

function show(id) {
  for (const s of ['setup', 'form', 'done']) $(s).hidden = s !== id;
}

function say(text, kind = '') {
  $('message').textContent = text ?? '';
  $('message').className = `message ${kind}`;
  $('message').hidden = !text;
}

function updateButton() {
  $('add').disabled = !chosen;
  $('add').textContent = !chosen ? 'Choose a ticket' : confirmDuplicate ? `Add another to ${chosen.number}` : `Add to ${chosen.number}`;
}

function node(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

const shortDate = (created) => {
  const d = new Date(created.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

const lineText = (line) => [line.device, line.repair.trim()].filter(Boolean).join(': ');

// A part belongs to one repair, so ask which when the ticket has several.
function showRepairs() {
  const lines = chosen?.lines ?? [];
  $('repair').replaceChildren(...lines.map((l) => new Option(lineText(l), l.id)));
  $('repair').value = String(chosen?.match?.lineId ?? lines[0]?.id ?? '');
  $('repair-row').hidden = lines.length < 2 || !settings.attachParts;
}

function ticketRow(ticket) {
  const row = node('label', 'ticket');
  const radio = node('input');
  radio.type = 'radio';
  radio.name = 'ticket';
  radio.value = ticket.id;
  radio.checked = chosen?.id === ticket.id;
  radio.addEventListener('change', () => {
    chosen = ticket;
    confirmDuplicate = false;
    say('');
    showRepairs();
    updateButton();
  });
  row.append(radio, node('strong', '', `${ticket.number}  ${ticket.customer}`), node('span', 'quiet', shortDate(ticket.created)));
  for (const line of ticket.lines) {
    row.append(node('span', 'line', lineText(line)), node('span', 'line quiet', line.status));
  }
  return row;
}

function render(tickets) {
  if (chosen && !tickets.some((t) => t.id === chosen.id)) {
    chosen = null;
    showRepairs();
  }
  $('tickets').querySelectorAll('.ticket').forEach((el) => el.remove());
  $('tickets').append(...tickets.map(ticketRow));
  updateButton();
}

async function load(run, texts) {
  const turn = ++latest;
  $('hint').textContent = texts.busy;
  try {
    const tickets = await run();
    if (turn !== latest) return;
    render(tickets);
    $('hint').textContent = tickets.length ? texts.some : texts.none;
  } catch (error) {
    if (turn !== latest) return;
    render([]);
    $('hint').textContent = '';
    say(error.message, 'bad');
  }
}

const suggest = () =>
  load(() => ask('suggest', { part }), {
    busy: 'Finding matching tickets…',
    some: 'Best matches for this part',
    none: 'No open ticket matches this part. Search for the ticket instead.',
  });

const search = (query) =>
  load(() => ask('search', { query }), { busy: 'Searching…', some: 'Search results, newest first', none: 'No tickets found.' });

let typing;
$('search').addEventListener('input', () => {
  clearTimeout(typing);
  say('');
  const query = $('search').value.trim();
  typing = setTimeout(() => (query.length >= 2 ? search(query) : suggest()), 400);
});
$('search').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') event.preventDefault();
});

function ticketAddress(ticket) {
  const host = settings.address.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return /^[a-z0-9-]+\.repairdesk\.co$/i.test(host) ? `https://${host}/index.php?r=ticket/view&id=${ticket.id}` : null;
}

$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!chosen || $('add').disabled) return;
  const ticket = chosen;
  const edited = { ...part, name: $('name').value.trim(), cost: Number($('cost').value) || 0, foreignPrice: foreign ? part.price : '', quantity: Number($('quantity').value) };
  if (!edited.name) return $('name').focus();
  say('');
  $('add').disabled = true;
  $('add').textContent = 'Adding…';
  $('tickets').disabled = true;
  try {
    const now = await ask('readPart', { tab: givenTab }).catch(() => null);
    if (now && !sameListing(now, part)) {
      part = now;
      await start();
      say('The listing changed while this was open. Check the part, then add it.', 'warn');
      return;
    }
    const result = await ask('add', { ticketId: ticket.id, lineId: Number($('repair').value) || null, part: edited, allowDuplicate: confirmDuplicate });
    if (result.duplicate) {
      confirmDuplicate = true;
      say(`${ticket.number} already has this part: ${result.name}.`, 'warn');
      return;
    }
    $('done-text').textContent = `Added to ${ticket.number} for ${ticket.customer}.`;
    const costText = `${edited.cost.toFixed(2)} ${settings.currency}`;
    $('cost-note').textContent =
      edited.cost && !result.costSaved
        ? `${result.costSaved === null ? 'The unit cost could not be checked.' : 'RepairDesk did not save the unit cost.'} Open the part in RepairDesk and make sure it says ${costText}. ${result.refusal ?? ''}`.trim()
        : '';
    $('cost-note').hidden = !$('cost-note').textContent;
    const attach = result.attach;
    $('attach-note').textContent = attach?.changes.length
      ? `Check this ticket. Attaching the part also changed: ${attach.changes.join('; ')}. Attaching is now turned off in settings.`
      : attach?.unchecked
        ? 'Check this ticket in RepairDesk. The extension tried to attach the part but could not confirm that nothing else changed. Attaching is now turned off in settings.'
        : attach && !attach.attached
          ? `The part is on the ticket but not under Attached Parts. ${attach.problem}`.trim()
          : '';
    $('attach-note').className = `message ${attach?.changes.length || attach?.unchecked ? 'bad' : 'warn'}`;
    $('attach-note').hidden = !$('attach-note').textContent;
    settings = (await ask('status')).settings; // The address may have been added since.
    const address = ticketAddress(ticket);
    if (address) $('done-link').href = address;
    $('done-link').parentElement.hidden = !address;
    show('done');
    $('done-close').focus();
  } catch (error) {
    say(error.message, 'bad');
  } finally {
    $('tickets').disabled = false;
    updateButton();
  }
});

async function close() {
  if (givenTab) window.close();
  else await ask('closePanel');
}
$('close').addEventListener('click', close);
$('done-close').addEventListener('click', close);
$('settings').addEventListener('click', () => ask('openSettings'));
$('connect').addEventListener('click', () => ask('openSettings'));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') close();
});

async function start() {
  if (!part) throw new Error('Open a product page first, then try again.');
  confirmDuplicate = false;
  say(''); // Clear an old token error after reconnecting.
  const status = await ask('status');
  settings = status.settings;
  if (!status.connected) return show('setup');
  $('name').value = suggestedName(part);
  const price = readPrice(part.price);
  foreign = Boolean(price) && price.currency !== settings.currency;
  document.querySelector('label[for="cost"]').textContent = `Unit cost (${settings.currency})`;
  $('cost').value = price && !foreign ? price.amount.toFixed(2) : '';
  $('listed').textContent = foreign ? `The listing says ${part.price}. Enter the cost in ${settings.currency}.` : '';
  $('listed').hidden = !foreign;
  $('quantity').value = part.quantity;
  $('option').textContent = part.options.map((o) => (o.name ? `${o.name}: ${o.value}` : o.value)).join(', ');
  $('option').hidden = !part.options.length;
  show('form');
  if (!part.title) {
    say('The part name could not be read from this page. Type it in.', 'warn');
    $('name').focus();
  } else $('search').focus();
  await suggest();
}

try {
  part = await ask('readPart', { tab: givenTab });
  await start();
} catch (error) {
  document.body.append(node('p', 'message bad', error.message));
}
// Pick up where staff left off once they have connected in the settings tab.
api.storage.onChanged.addListener((changes) => {
  if (changes.token && part && $('done').hidden) start();
});
