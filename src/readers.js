// Reads the part off a listing page. A plain script, because content scripts
// can't be modules. Anything it can't find is left empty for staff to fill in.
(() => {
  const text = (el) => (el?.textContent ?? '').replace(/[\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim();

  function first(doc, selectors) {
    for (const s of selectors) {
      for (const el of doc.querySelectorAll(s)) if (text(el)) return el;
    }
    return null;
  }

  const priceIn = (raw) => /(?:[A-Z]{1,3}\s?)?[$€£¥]\s?\d[\d.,]*|[A-Z]{3}\s?\d[\d.,]*|\d[\d.,]*\s?(?:€|[A-Z]{3}\b)/.exec(raw)?.[0].replace(/[.,]$/, '') ?? '';

  // A bare "$" could be either country's dollar, so say which site it came from.
  function withCurrency(price, currency) {
    return price && /^\$/.test(price) && currency ? `${currency} ${price}` : price;
  }

  function quantity(raw) {
    const n = Number.parseInt(raw, 10);
    return n >= 1 && n <= 999 ? n : 1;
  }

  const amazon = {
    id: 'amazon',
    matches: (url) => /(^|\.)amazon\.(ca|com)$/.test(url.hostname) && /\/(?:dp|gp\/product)\/[A-Z0-9]{10}/i.test(url.pathname),
    read(doc, url) {
      const fromUrl = /\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i.exec(url.pathname)?.[1];
      const asin = doc.querySelector('input#ASIN')?.value || fromUrl;
      const price = first(doc, [
        '#corePrice_feature_div .a-price:not(.a-text-price) .a-offscreen',
        '#corePriceDisplay_desktop_feature_div .a-price:not(.a-text-price) .a-offscreen',
        '#corePriceDisplay_desktop_feature_div .a-price:not(.a-text-price)',
        '#apex_desktop .a-price:not(.a-text-price) .a-offscreen',
        '#price_inside_buybox',
        '#priceblock_ourprice',
      ]);
      const options = [];
      const add = (name, value) => {
        if (value && !options.some((o) => o.value === value)) options.push({ name: name.replace(/\s*:\s*$/, ''), value });
      };
      for (const row of doc.querySelectorAll('#twister [id^="variation_"]')) {
        const value = text(row.querySelector('.selection')) || text(row.querySelector('option:checked:not([value="-1"])'));
        add(text(row.querySelector('.a-form-label')), value);
      }
      for (const row of doc.querySelectorAll('[id^="inline-twister-row-"]')) {
        add(
          text(row.querySelector('[id^="inline-twister-dim-title-"] .a-color-secondary')),
          text(row.querySelector('[id^="inline-twister-expanded-dimension-text-"]')),
        );
      }
      return {
        site: 'amazon',
        title: text(doc.querySelector('#productTitle')),
        link: `${url.origin}/dp/${asin.toUpperCase()}`,
        price: withCurrency(priceIn(text(price)), url.hostname.endsWith('.ca') ? 'CAD' : 'USD'),
        options,
        quantity: quantity(doc.querySelector('select#quantity, input#quantity')?.value),
      };
    },
  };

  // The id of the chosen colour and size, from aliexpress-page.js. The page could
  // put anything there, so only digits are accepted.
  function chosenSku(doc) {
    const { dataset } = doc.documentElement;
    delete dataset.addToTicketSku;
    doc.dispatchEvent(new doc.defaultView.Event('add-to-ticket:sku'));
    const id = dataset.addToTicketSku;
    delete dataset.addToTicketSku;
    return /^\d{6,20}$/.test(id) ? id : null;
  }

  const aliexpress = {
    id: 'aliexpress',
    matches: (url) => /(^|\.)aliexpress\.(com|us)$/.test(url.hostname) && /\/item\/(?:[^/]+\/)?\d+\.html/.test(url.pathname),
    read(doc, url) {
      const id = /(\d+)\.html/.exec(url.pathname)[1];
      const title =
        text(first(doc, ['h1[data-pl="product-title"]', '[class*="title--wrap"] h1', 'h1'])) ||
        (doc.querySelector('meta[property="og:title"]')?.content ?? '').replace(/\s*[-|]\s*AliExpress.*$/i, '');
      const price = first(doc, ['[class*="price--current"]', '[class*="price-default--current"]', '.product-price-current', '.product-price-value']);
      const options = [];
      for (const row of doc.querySelectorAll('[class*="sku-item--property"], .sku-property')) {
        const heading = text(row.querySelector('[class*="sku-item--title"], .sku-title'));
        const [, name = '', value = ''] = /^([^:]*):\s*(.*)$/.exec(heading) ?? [];
        const chosen = row.querySelector('[class*="sku-item--selected"], .selected');
        const label = value || chosen?.getAttribute('title') || chosen?.querySelector('img')?.alt || text(chosen);
        if (label) options.push({ name: name.trim(), value: label.trim() });
      }
      // AliExpress doesn't document this. ?sku_id= alone opens the default colour.
      const sku = chosenSku(doc);
      const preselect = sku ? `?pdp_ext_f=${encodeURIComponent(JSON.stringify({ sku_id: sku }))}` : '';
      return {
        site: 'aliexpress',
        title,
        link: `${url.origin}/item/${id}.html${preselect}`,
        price: priceIn(text(price)),
        options,
        quantity: quantity(doc.querySelector('[class*="quantity"] input, .product-quantity input')?.value),
      };
    },
  };

  const sites = [amazon, aliexpress];
  globalThis.AddToTicketReaders = {
    find: (href) => sites.find((s) => s.matches(new URL(href))) ?? null,
    read(doc, href) {
      const url = new URL(href);
      return sites.find((s) => s.matches(url))?.read(doc, url) ?? null;
    },
  };
})();
