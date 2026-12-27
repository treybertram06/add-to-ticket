// AliExpress keeps the id of each colour and size in its own JavaScript, where the
// extension's other scripts can't look. This one runs inside the page. When
// readers.js asks, it leaves the chosen id on the <html> element for a moment.
document.addEventListener('add-to-ticket:sku', () => {
  const chosen = [...document.querySelectorAll('[data-sku-col][class*="sku-item--selected"]')].map((el) => el.dataset.skuCol.replace('-', ':'));
  if (!chosen.length) return;
  try {
    const paths = window._d_c_.lifeCycleEventList.map((e) => e?.data?.SKU?.skuPaths).find(Array.isArray);
    // A path can hold more than the page shows, such as the only place it ships
    // from. More than one match means that something hasn't been chosen yet.
    const matches = paths.filter(({ path }) => chosen.every((c) => path.split(/[;,]/).includes(c)));
    // skuId itself is too long for a JavaScript number and comes out wrong.
    const id = matches.length === 1 && matches[0].skuIdStr;
    if (id) document.documentElement.dataset.addToTicketSku = id;
  } catch {
    // The page has changed. The order link then opens on the default colour.
  }
});
