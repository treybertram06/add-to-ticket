// AliExpress keeps the id of each colour and size in its own JavaScript, where the
// extension's other scripts can't look. This one runs inside the page. When
// readers.js asks, it leaves the chosen id on the <html> element for a moment.
document.addEventListener('add-to-ticket:sku', () => {
  const key = (parts) => parts.map((p) => p.trim().replace('-', ':')).sort().join(';');
  const chosen = [...document.querySelectorAll('[data-sku-col][class*="sku-item--selected"]')].map((el) => el.dataset.skuCol);
  if (!chosen.length) return;
  try {
    const paths = window._d_c_.lifeCycleEventList.map((e) => e?.data?.SKU?.skuPaths).find(Array.isArray);
    // skuId itself is too long for a JavaScript number and comes out wrong.
    const id = paths.find((p) => key(p.path.split(/[;,]/)) === key(chosen))?.skuIdStr;
    if (id) document.documentElement.dataset.addToTicketSku = id;
  } catch {
    // The page has changed. The order link then opens on the default colour.
  }
});
