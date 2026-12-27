// A small RepairDesk client. It knows nothing about the browser, so the tests
// can run it with a stand-in fetch.
const BASE = 'https://api.repairdesk.co/api/web';

export class RepairDeskError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const MESSAGES = {
  no_token: 'Add your RepairDesk token in settings first.',
  bad_token: 'RepairDesk rejected the token. It may have expired. Create a new one and save it in settings.',
  forbidden: 'The token is missing a permission. It needs Tickets: Update and Inventory: View.',
  not_found: 'RepairDesk could not find that ticket.',
  busy: 'RepairDesk is handling too many requests. Wait a minute and try again.',
  down: 'RepairDesk is not responding. Try again in a moment.',
};
const fail = (code, message) => new RepairDeskError(code, message ?? MESSAGES[code]);

function validationMessage(body) {
  const details = Object.values(body?.errors ?? {}).flat().filter(Boolean);
  return `RepairDesk did not accept the request: ${details.join('; ') || body?.message || 'no reason given'}`;
}

export function createClient({ getToken, fetch = globalThis.fetch.bind(globalThis), timeout = 25000 }) {
  async function call(method, path, { query, body } = {}) {
    const token = await getToken();
    if (!token) throw fail('no_token');
    const url = new URL(BASE + path);
    for (const [key, value] of Object.entries(query ?? {})) {
      for (const v of [value].flat()) if (v !== undefined && v !== '') url.searchParams.append(key, v);
    }
    let res;
    let json;
    try {
      res = await fetch(url.href, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(body && { 'Content-Type': 'application/json' }),
        },
        body: body && JSON.stringify(body),
        credentials: 'omit',
        signal: AbortSignal.timeout(timeout),
      });
      json = await res.json().catch(() => null);
    } catch {
      throw fail('down');
    }
    // v1 always answers HTTP 200 and puts the real status in the body.
    const status = res.ok ? (json?.statusCode ?? res.status) : res.status;
    if (status === 401) throw fail('bad_token');
    if (status === 403) throw fail('forbidden');
    if (status === 404) throw fail('not_found');
    if (status === 429) throw fail('busy');
    if (status >= 500 || !json) throw fail('down');
    if (status >= 400) throw fail('rejected', validationMessage(json));
    return json.data;
  }

  async function listTickets(query, maxPages = 1) {
    const out = [];
    for (let page = 1; page <= maxPages; page++) {
      const data = await call('GET', '/v2/tickets', {
        query: { sort_column: 'created_date', sort_order: 'DESC', pagesize: 100, ...query, page },
      });
      out.push(...data.records);
      if (page >= data.lastPage || !data.records.length) break;
    }
    return out;
  }

  return {
    statuses: () => call('GET', '/v1/statuses'),
    suppliers: async () => (await call('GET', '/v2/inventory/special-orders/metadata')).suppliers,
    listTickets,
    recentSpecialOrders: async () =>
      (await call('GET', '/v2/inventory/special-orders', { query: { sort_column: 'id', sort_order: 'DESC', pagesize: 100 } })).records,
    addSpecialPart: (ticketId, body) => call('POST', `/v2/tickets/${Number(ticketId)}/special-parts`, { body }),
  };
}
