// The only part that holds the token and talks to RepairDesk. Pages and the
// scripts running in them can't reach it; see `trusted`.
import { api } from './platform.js';
import { readToken, saveToken, clearToken } from './vault.js';
import { createClient, RepairDeskError } from './repairdesk.js';
import { toTicket, searchLocal, remoteQueries, mergeTickets } from './tickets.js';
import { rankTickets } from './match.js';
import { guessCurrency } from './money.js';
import { requestBody, findDuplicate } from './part.js';
import { attachBody, attachProblem, newlyAttached, ticketChanges } from './attach.js';

const CACHE_MS = 3 * 60 * 1000;
const FINISHED = /closed|cancel/i;
const TOKEN_LENGTH = 64;

let client = createClient({ getToken: readToken });
let cache = null;

const DEFAULTS = { openStatuses: null, suppliers: {}, staffName: '', address: '', attach: true };
const getSettings = async () => ({ ...DEFAULTS, currency: guessCurrency(), ...(await api.storage.local.get('settings')).settings });

// Status names are each shop's own, so go by the type RepairDesk gives them.
// "Waiting for parts" comes first because that is what this extension is for.
function defaultOpenStatuses(statuses) {
  const open = statuses.filter((s) => !FINISHED.test(s.type ?? '')).map((s) => s.name);
  const waiting = open.filter((n) => /part/i.test(n));
  return [...waiting, ...open.filter((n) => !waiting.includes(n))];
}

async function openStatuses() {
  const saved = (await getSettings()).openStatuses;
  return saved?.length ? saved : defaultOpenStatuses(await client.statuses());
}

async function openTickets() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache;
  const statuses = await openStatuses();
  const tickets = (await client.listTickets({ 'status[]': statuses }, 4)).map(toTicket);
  cache = { at: Date.now(), tickets, statuses };
  return cache;
}

// Adds the part. `known` holds the ids of the special orders from before, so if no
// answer comes back it can tell whether this part was saved after all.
async function addPart(ticketId, part, options, known) {
  try {
    await client.addSpecialPart(ticketId, requestBody(part, options));
  } catch (error) {
    if (error.code !== 'down') throw error;
    const orders = await client.recentSpecialOrders().catch(() => null);
    if (!orders) {
      throw new RepairDeskError('unknown', 'RepairDesk did not answer, so the part may or may not have been added. Check the ticket before trying again.');
    }
    if (!findDuplicate(orders.filter((o) => !known.has(o.id)), ticketId, part)) {
      error.message = 'RepairDesk did not answer and the part was not added. Check the ticket, then try again.';
      throw error;
    }
  }
}

// Orders the part and puts it under Attached Parts in one request. Returns:
//   added    the order was made
//   attached it is under Attached Parts
//   changes  anything else on the ticket that changed, which should be nothing
//   reason   why it was not attached
//   badStock RepairDesk gave the new part a stock count below zero, which it does
//            now and then for no reason we could find
// It throws when it can't tell whether the part was saved. If it returns without
// `added`, nothing was saved and the part can safely be ordered the plain way.
async function attachPart(ticketId, lineId, part, settings, known) {
  const result = { added: false, attached: false, changes: [], reason: '', badStock: false };
  let before;
  let body;
  try {
    const [v2, suppliers] = await Promise.all([client.ticket(ticketId), client.suppliers().catch(() => [])]);
    // Read last, because its totals are sent back and must be fresh.
    before = await client.ticketDetail(ticketId);
    result.reason = attachProblem(before, v2, lineId) ?? '';
    if (result.reason) return result;
    const supplier = suppliers.find((s) => Number(s.id) === Number(settings.suppliers[part.site]));
    body = attachBody(before, v2, lineId, part, { supplier, staffName: settings.staffName });
  } catch (error) {
    if (!(error instanceof RepairDeskError)) throw error;
    return { ...result, reason: error.message };
  }

  let unanswered = false;
  await client.updateTicket(ticketId, body).catch((error) => {
    result.reason = error.code === 'down' ? 'RepairDesk ran into an error.' : error.message;
    unanswered = error.code === 'down' && error.status !== 500; // It could still go through later.
  });

  // "Saved" doesn't mean the part was, and an error doesn't mean nothing was.
  let after;
  let orders;
  try {
    [after, orders] = await Promise.all([client.ticketDetail(ticketId), client.recentSpecialOrders()]);
  } catch {
    throw new RepairDeskError('unknown', 'RepairDesk stopped answering, so the part may or may not have been added. Check the ticket before trying again.');
  }
  const added = newlyAttached(before, after, lineId, part.name);
  result.attached = Boolean(added);
  result.badStock = Number(added?.in_stock) < 0;
  result.added = result.attached || Boolean(findDuplicate(orders.filter((o) => !known.has(o.id)), ticketId, part));
  result.changes = ticketChanges(before, after, added);
  // Never let it touch a second ticket after it changed something it shouldn't.
  if (result.changes.length) await api.storage.local.set({ settings: { ...(await getSettings()), attach: false } });
  if (unanswered && !result.added) {
    const changed = result.changes.length ? ` It also changed: ${result.changes.join('; ')}.` : '';
    throw new RepairDeskError('unknown', `RepairDesk did not answer in time and the part is not on the ticket yet. It may still appear, so check the ticket before trying again.${changed}`);
  }
  if (!result.attached && !result.reason) result.reason = 'RepairDesk did not attach it.';
  return result;
}

// The tax class of the repair, or else of any other repair on the ticket.
async function ticketTaxClass(ticketId, lineId) {
  const ticket = await client.ticketDetail(ticketId).catch(() => null);
  const lines = [...(ticket?.devices ?? [])].sort((a, b) => (Number(b.id) === lineId) - (Number(a.id) === lineId));
  return lines.map((d) => Number(d.taxclass?.id)).find(Boolean) ?? 0;
}

const handlers = {
  async status() {
    const settings = await getSettings();
    return { connected: Boolean(await readToken()), settings };
  },

  async suggest({ part }) {
    const { tickets, statuses } = await openTickets();
    return rankTickets(tickets, part, { statusOrder: statuses });
  },

  async search({ query }) {
    const local = searchLocal((await openTickets()).tickets, query);
    const remote = await Promise.all(remoteQueries(query).map((q) => client.listTickets({ ...q, pagesize: 20 })));
    return mergeTickets(local, remote.flat().map(toTicket)).slice(0, 20);
  },

  async add({ ticketId, lineId, part, allowDuplicate }) {
    const settings = await getSettings();
    const before = await client.recentSpecialOrders();
    const known = new Set(before.map((o) => o.id));
    if (!allowDuplicate) {
      const existing = findDuplicate(before, ticketId, part);
      if (existing) return { duplicate: true, name: existing.name };
    }
    const attach = settings.attach ? await attachPart(ticketId, lineId, part, settings, known) : null;
    const options = { supplierId: settings.suppliers[part.site], staffName: settings.staffName };
    let withoutCost = false;
    let refusal = '';
    // Once attachPart has ordered it, a second request would order it twice.
    if (!attach?.added && !part.cost) await addPart(ticketId, part, options, known);
    if (!attach?.added && part.cost) {
      const taxClass = await ticketTaxClass(ticketId, lineId);
      try {
        await addPart(ticketId, part, { ...options, withCost: true, taxClass }, known);
      } catch (error) {
        // Try again without the cost only after a clear refusal. After a timeout the
        // first request could still go through, and the part would be added twice.
        if (error.code !== 'rejected' && error.status !== 500) throw error;
        withoutCost = true;
        if (error.code === 'rejected') refusal = error.message;
        await addPart(ticketId, part, options, known);
      }
    }
    // Look at what was really saved instead of trusting the answer.
    const orders = await client.recentSpecialOrders().catch(() => null);
    const saved = orders && findDuplicate(orders.filter((o) => !known.has(o.id)), ticketId, part);
    const costSaved = saved ? Math.abs(Number(saved.cost_price) - part.cost) < 0.005 : null;
    return { added: true, costSaved: withoutCost ? false : costSaved, refusal, attach };
  },

  // Saving and checking are separate, so a token can be checked again later
  // without pasting it again.
  async saveToken({ token }) {
    // A copy can bring along quotes, line breaks or the word "Bearer".
    const value = String(token ?? '').replace(/^\s*bearer\s+/i, '').replace(/[^\x21-\x7e]|["'`]/g, '');
    if (!value) throw new RepairDeskError('bad_token', 'Paste your RepairDesk API token first.');
    await saveToken(value);
    cache = null;
  },

  async checkToken() {
    try {
      await client.listTickets({ pagesize: 1 });
      await client.suppliers();
    } catch (error) {
      const length = (await readToken())?.length;
      if (error.code === 'bad_token' && length === TOKEN_LENGTH) {
        error.message =
          'RepairDesk does not recognize this token. If you typed it or copied it from a picture, one wrong character is enough. Copy it straight from RepairDesk.';
      } else if (error.code === 'bad_token') {
        error.message =
          `RepairDesk did not accept this token. It has ${length} characters, and API tokens have ${TOKEN_LENGTH}. ` +
          'It may be cut short, or it may be the older API key from the same RepairDesk page. Use Generate API Token and copy the whole token.';
      }
      throw error;
    }
  },

  async lists() {
    const [statuses, suppliers] = await Promise.all([client.statuses(), client.suppliers()]);
    return { statuses, suppliers, openStatuses: await openStatuses() };
  },

  async saveSettings({ settings }) {
    const { openStatuses, suppliers, staffName, address, currency, attach } = settings;
    await api.storage.local.set({ settings: { openStatuses, suppliers, staffName, address, currency, attach } });
    cache = null;
  },

  async disconnect() {
    await clearToken();
    cache = null;
  },

  readPart: ({ tab }, sender) => api.tabs.sendMessage(tab ?? sender.tab.id, { type: 'readPart' }),

  closePanel: (_, sender) => api.tabs.sendMessage(sender.tab.id, { type: 'closePanel' }),

  openSettings: () => api.runtime.openOptionsPage(),
};

// Only this extension's own pages may ask for tickets or add parts. A script
// running in a shopping page has that page's address, so it is turned away.
const trusted = (sender) => sender.id === api.runtime.id && (sender.url ?? '').startsWith(api.runtime.getURL(''));

api.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type === 'openWindow' && sender.tab) {
    api.windows.create({ url: api.runtime.getURL(`ui/panel.html?tab=${sender.tab.id}`), type: 'popup', width: 440, height: 720 });
    return false;
  }
  const handler = Object.hasOwn(handlers, message?.type) && handlers[message.type];
  if (!handler || !trusted(sender)) return false;
  Promise.resolve()
    .then(() => handler(message, sender))
    .then(
      (data) => respond({ ok: true, data }),
      (error) => {
        if (!(error instanceof RepairDeskError)) console.error(error); // A bug, so leave a trace.
        respond({
          ok: false,
          code: error.code ?? 'bug',
          detail: error.detail ?? '',
          message: error instanceof RepairDeskError ? error.message : 'Something went wrong in the extension.',
        });
      },
    );
  return true;
});

api.action.onClicked.addListener(async (tab) => {
  try {
    await api.tabs.sendMessage(tab.id, { type: 'openPanel' });
  } catch {
    api.runtime.openOptionsPage(); // Not a shopping page.
  }
});

api.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') api.runtime.openOptionsPage();
});
