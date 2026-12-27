// Ranks a shop's open tickets against a listing. Fixed rules, no network.

const NUM = String.raw`\d{1,2}`;
const deburr = (s) => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');

export function clean(text) {
  return deburr(text)
    .toLowerCase()
    .replace(/[’'"″]/g, ' ')
    .replace(/\bs(\d{1,2})\+/g, 's$1 plus')
    .replace(/(\d)\s*\+/g, '$1 plus')
    .replace(/\bpro\s*max\b|\bpromax\b/g, 'promax')
    .replace(/\b(\d{1,2})(st|nd|rd|th)\s+gen(eration)?\b/g, '$1')
    .replace(/\bgen(eration)?\s*(\d{1,2})\b/g, '$2')
    .replace(/\b(\d{1,2})\.0\b/g, '$1') // "Studio 3.0" is "Studio 3"
    .replace(/\bps\s?([345])\b/g, 'playstation $1')
    .replace(/\s+/g, ' ')
    .trim();
}

// "iPhone 13 Mini/13/13 Pro" names three phones after one word, so each family
// reads a whole list of models that follows its name.
const JOIN = String.raw`(?:\s*(?:[\/,&|;+]|\band\b|\bor\b|\bfor\b)\s*|\s+)`;

function readList(text, anchor, item, toKey) {
  const found = new Set();
  const anchorRe = new RegExp(anchor, 'g');
  const itemRe = new RegExp(item, 'y');
  const joinRe = new RegExp(`${JOIN}(?:${anchor}\\s*)?`, 'y');
  let a;
  while ((a = anchorRe.exec(text))) {
    let at = anchorRe.lastIndex;
    while (text[at] === ' ' || text[at] === '-') at++;
    for (;;) {
      itemRe.lastIndex = at;
      const m = itemRe.exec(text);
      if (!m) break;
      found.add(toKey(m));
      joinRe.lastIndex = itemRe.lastIndex;
      const j = joinRe.exec(text);
      if (!j) break;
      at = joinRe.lastIndex;
    }
  }
  return found;
}

const END = String.raw`(?![\w.]|\s*(?:pcs|pc|pack|piece|pieces|inch|in|mm|mah|w|h|x|%|years?|days?|months?)\b)`;

function iphones(text) {
  const suffix = String.raw`(?:\s*(promax|pro|plus|mini|air))?`;
  return readList(
    text,
    String.raw`\b(?:iphone|iph)`,
    String.raw`(?:(\d{1,2})(e|s)?|(se)(?:\s*\(?(20\d\d|[123])\b\)?)?|(xs\s?max|xs|xr|x)|(air))${suffix}${END}`,
    (m) => {
      if (m[3]) {
        const gen = { 2016: '1', 2020: '2', 2022: '3' }[m[4]] ?? m[4] ?? '';
        return `iphone se${gen}`;
      }
      return `iphone ${(m[1] ? m[1] + (m[2] ?? '') : (m[5] ?? m[6]).replace(/\s/g, ''))}${m[7] ? ` ${m[7]}` : ''}`;
    },
  );
}

const GALAXY_VARIANT = String.raw`(?:\s*(ultra|plus|fe|edge|lite))?`;

function galaxies(text) {
  const found = new Set();
  const key = (m) => `galaxy ${m[1]}${m[2]}${m[3] ? ` ${m[3]}` : ''}`;
  // Letter and number joined together are clear without the word Galaxy.
  for (const m of text.matchAll(new RegExp(String.raw`\b([samfj])(\d{1,2})${GALAXY_VARIANT}(?!\w)`, 'g'))) found.add(key(m));
  for (const m of text.matchAll(new RegExp(String.raw`\bnote\s*(${NUM})${GALAXY_VARIANT}(?!\w)`, 'g'))) {
    found.add(`galaxy note${m[1]}${m[2] ? ` ${m[2]}` : ''}`);
  }
  for (const m of text.matchAll(/\b(?:z\s*)?(flip|fold)\s*(\d)(?!\w)/g)) found.add(`galaxy z ${m[1]}${m[2]}`);
  return found;
}

const IPAD_YEARS = {
  'ipad 2017': 'ipad 5', 'ipad 2018': 'ipad 6', 'ipad 2019': 'ipad 7', 'ipad 2020': 'ipad 8', 'ipad 2021': 'ipad 9',
  'ipad 2022': 'ipad 10', 'ipad 2025': 'ipad 11',
  'ipad air 2019': 'ipad air 3', 'ipad air 2020': 'ipad air 4', 'ipad air 2022': 'ipad air 5',
  'ipad mini 2019': 'ipad mini 5', 'ipad mini 2021': 'ipad mini 6', 'ipad mini 2024': 'ipad mini 7',
};

function ipads(text) {
  const found = readList(
    text,
    String.raw`\bipad`,
    String.raw`(?:(air|mini|pro)\s*)?(20\d\d|\d{1,2}(?:\.\d)?)(?![\w.])`,
    (m) => {
      const key = `ipad ${m[1] ? `${m[1]} ` : ''}${m[2]}`;
      return IPAD_YEARS[key] ?? key;
    },
  );
  // "iPad Air 4/5" keeps the family of the model before it.
  for (const m of text.matchAll(/\bipad (air|mini)\s*(\d)\s*(?:\/|&|and)\s*(\d)(?!\w)/g)) {
    found.delete(`ipad ${m[3]}`);
    found.add(`ipad ${m[1]} ${m[3]}`);
  }
  return found;
}

function pixels(text) {
  return readList(
    text,
    String.raw`\b(?:google\s+)?pixel`,
    String.raw`(\d{1,2})(a)?(?:\s*(pro\s?xl|pro\s?fold|pro|xl|fold))?${END}`,
    (m) => `pixel ${m[1]}${m[2] ?? ''}${m[3] ? ` ${m[3].replace(/\s/g, '')}` : ''}`,
  );
}

function consoles(text) {
  const found = new Set();
  for (const m of text.matchAll(/\bplaystation\s*([345])(?!\w)/g)) found.add(`playstation ${m[1]}`);
  for (const m of text.matchAll(/\bxbox\s*(one\s*[sx]?|series\s*[sx]|360)(?!\w)/g)) found.add(`xbox ${m[1].replace(/\s+/g, ' ')}`);
  for (const m of text.matchAll(/\bswitch\s*(oled|lite|2)?(?=\W|$)/g)) {
    if (/\bnintendo\b/.test(text) || text.startsWith('switch')) found.add(`switch${m[1] ? ` ${m[1]}` : ''}`);
  }
  return found;
}

function watches(text) {
  const found = new Set();
  for (const m of text.matchAll(/\b(?:apple\s*watch|iwatch|watch)?\s*series\s*(\d{1,2})(?!\w)/g)) {
    if (/watch/.test(text) || /^series/.test(text)) found.add(`watch ${m[1]}`);
  }
  return found;
}

// Printed model numbers such as A2337, SM-S918W or 15-fc0008ca.
function codes(text) {
  const found = new Set();
  for (const m of text.matchAll(/\b(?:sm-)?([a-z]{1,3}\d{3,5}[a-z]{0,2}|\d{2}-[a-z]{2}\d{1,4}[a-z]{0,3})\b/g)) {
    if (!/^(ip|mah|usb|ddr|rtx|gtx)\d/.test(m[1])) found.add(m[1]);
  }
  return found;
}

const FAMILIES = { iphone: iphones, galaxy: galaxies, ipad: ipads, pixel: pixels, console: consoles, watch: watches };

export function readModels(raw) {
  const text = clean(raw);
  const models = {};
  for (const [family, read] of Object.entries(FAMILIES)) {
    const set = read(text);
    if (set.size) models[family] = set;
  }
  const brand = /\b(iphone|ipad|galaxy|samsung|pixel)\b/.exec(text)?.[1];
  // "S23" can also be a part number, so an Apple or Google listing ignores it.
  if (models.galaxy && ['iphone', 'ipad', 'pixel'].includes(brand) && !/\b(samsung|galaxy)\b/.test(text)) delete models.galaxy;
  return { models, codes: codes(text), text };
}

const REPAIRS = {
  screen: /screen|lcd|oled|amoled|display|digiti[sz]er|touch panel|\bxo7\b|\bx07\b/,
  battery: /batter/,
  'charging port': /charg\w*\s*(port|dock|flex|connector|board)|(usb.?c|type.?c|lightning)\s*(port|dock|connector)|dock connector|dc jack|power jack/,
  'back glass': /back\s*(glass|cover|housing|panel|door)|rear\s*(glass|cover|housing)|battery (cover|door)/,
  camera: /camera/,
  speaker: /speaker|earpiece|loudspeaker/,
  button: /button|(power|volume|lock) (flex|switch)/,
  'hdmi port': /hdmi/,
  keyboard: /keyboard|keycap/,
  hinge: /hinge/,
  fan: /\bfan\b|heatsink|cooler/,
  storage: /\bssd\b|hard drive|nvme/,
  joystick: /joy.?stick|thumb.?stick|analog stick|joy.?con/,
};

export function readRepairs(raw) {
  const text = clean(raw);
  const found = new Set(Object.keys(REPAIRS).filter((k) => REPAIRS[k].test(text)));
  // "Battery cover" is a back glass, not a battery.
  if (found.has('back glass') && found.has('battery') && !/batter\w*/.test(text.replace(/batter\w* ?(cover|door)/g, ''))) found.delete('battery');
  return found;
}

const FILLER = new Set(
  `for the and with of a an new replacement compatible repair kit tool tools part parts assembly original oem genuine premium
   apple samsung google sony nintendo microsoft asus hp dell acer lenovo lg motorola garmin huawei xiaomi oneplus
   galaxy black white blue red gold silver green pink purple gray grey all models model inch gen series wifi cellular`.split(/\s+/),
);

const words = (raw) =>
  clean(raw).replace(/[^a-z0-9.-]+/g, ' ').split(' ').filter((w) => w && !FILLER.has(w) && (w.length > 1 || /\d/.test(w)));

const near = (a, b) => a === b || (a.length >= 6 && b.length >= 6 && /\d/.test(a) && (a.startsWith(b) || b.startsWith(a)));

// Without a device, a model named in the repair still counts ("iPhone 12 back
// glass"). Its other words are left to keywordScorer, or every "Battery
// Replacement" would match every battery.
function deviceScore(line, listing, option) {
  const device = line.device;
  const own = readModels(device || line.repair);
  const families = Object.keys(own.models);

  for (const code of own.codes) {
    if ([...listing.codes].some((c) => near(c, code))) return { score: 70 };
  }
  for (const family of families) {
    const listed = listing.models[family];
    if (!listed) continue;
    const mine = [...own.models[family]];
    if (option.models[family]) {
      if (mine.some((m) => option.models[family].has(m))) return { score: 75 };
      return mine.some((m) => listed.has(m)) ? { score: 25 } : { score: -40, clash: true };
    }
    if (mine.some((m) => listed.has(m))) return { score: 65 };
    // A ticket that says only "iPhone SE" may still be the listed SE 2020.
    if (mine.some((m) => [...listed].some((l) => /^iphone se/.test(m) && /^iphone se/.test(l) && (m === 'iphone se' || l === 'iphone se')))) {
      return { score: 50 };
    }
    return { score: -40, clash: true };
  }
  // The listing names other devices of a known kind, and this one isn't there.
  if (families.length && Object.keys(listing.models).length) return { score: -40, clash: true };

  const mine = [...new Set(words(device))];
  if (!mine.length) return { score: 0 };
  const theirs = words(listing.text);
  const hit = mine.filter((w) => theirs.some((t) => near(t, w)));
  const share = hit.length / mine.length;
  // One shared bare number says nothing by itself.
  if (!hit.some((w) => /[a-z]/.test(w)) && hit.length < 2) return { score: 0 };
  return share === 1 ? { score: 60 } : { score: Math.round(share * 35) };
}

const isRepairWord = (w) => Object.values(REPAIRS).some((re) => re.test(w));

// Many jobs have no device picked, only a line such as "Beats Studio 3 Headband
// Replacement". Words the listing shares with such a line count for more when
// few other open tickets use them. The device itself is scored by deviceScore.
const COMMON = new Set(
  'pro max promax mini plus ultra lite air wired wireless accessories top set fits fit data recovery diagnostic water damage clean cleaning service support sale cable flex motherboard logic board housing frame cover case'.split(' ')
);
function keywords(raw) {
  const list = words(raw).filter((w) => !COMMON.has(w));
  const out = new Set();
  list.forEach((w, i) => {
    if (isRepairWord(w)) return;
    if (/[a-z]/.test(w)) out.add(w);
    // A number only means something with the word before it: "studio 3".
    else if (i > 0 && /^[a-z]{2,}$/.test(list[i - 1])) out.add(`${list[i - 1]} ${w}`);
  });
  return out;
}

function keywordScorer(tickets, listingText) {
  const theirs = keywords(listingText);
  const lines = new Map();
  const uses = new Map();
  for (const line of tickets.flatMap((t) => t.lines)) {
    const own = keywords(line.repair);
    lines.set(line, own);
    for (const w of own) uses.set(w, (uses.get(w) ?? 0) + 1);
  }
  const rarity = (w) => Math.max(0, 1 - Math.log(uses.get(w)) / Math.log(lines.size + 2));
  return (line) => {
    const shared = [...lines.get(line)].filter((w) => theirs.has(w));
    return Math.min(70, shared.reduce((sum, w) => sum + 28 * rarity(w), 0));
  };
}

const DAY = 864e5;

export function rankTickets(tickets, part, { statusOrder = [], now = Date.now(), limit = 5 } = {}) {
  const optionText = (part.options ?? []).map((o) => o.value).join(' ; ');
  const listing = readModels(`${part.title} ; ${optionText}`);
  const option = readModels(optionText);
  const wanted = readRepairs(part.title);

  // When the listing says what it fits, sharing only a repair is not a match.
  const namesDevice = Object.keys(listing.models).length > 0 || listing.codes.size > 0;

  const sharedWords = keywordScorer(tickets, listing.text);

  const ranked = [];
  for (const ticket of tickets) {
    let best = null;
    for (const line of ticket.lines) {
      const device = deviceScore(line, listing, option);
      const shared = sharedWords(line);
      const evidence = Math.max(device.score, shared);
      // Skip the line, not the ticket: another line may still match.
      if (device.clash || (namesDevice && evidence < 15)) continue;
      const repairs = readRepairs(line.repair);
      let score = evidence;
      if ([...repairs].some((r) => wanted.has(r))) score += 25;
      else if (repairs.size && wanted.size) score -= 10;
      const place = statusOrder.indexOf(line.status);
      if (place === 0) score += 10;
      else if (place > 0) score += 4;
      const age = Math.max(0, (now - Date.parse((ticket.created ?? '').replace(' ', 'T'))) / DAY);
      score += 8 * 0.5 ** ((Number.isFinite(age) ? age : 365) / 30);
      if (!best || score > best.score) best = { score, lineId: line.id, fits: evidence >= 15 };
    }
    if (best) ranked.push({ ...ticket, match: best });
  }
  // Tickets that share only a repair are a last resort.
  const anyFits = ranked.some((t) => t.match.fits);
  return ranked
    .filter((t) => t.match.score >= 20 && (t.match.fits || !anyFits))
    .sort((a, b) => b.match.score - a.match.score)
    .slice(0, limit);
}
