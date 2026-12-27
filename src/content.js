// Puts the button on listing pages and opens the panel. It never sees the
// token, tickets or customers: the panel is the extension's own page, in a
// frame the shopping site can't look into.
(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const { find, read } = globalThis.AddToTicketReaders;

  // Styles are set from script because a strict site can block <style> tags.
  const styled = (tag, style) => {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(style)) el.style.setProperty(name, value, 'important');
    return el;
  };
  const host = styled('div', { position: 'fixed', right: '20px', bottom: '20px', 'z-index': '2147483647', display: 'none' });
  const root = host.attachShadow({ mode: 'closed' });
  const button = styled('button', {
    font: '600 15px/1 system-ui, sans-serif', color: '#fff', background: '#14532d', border: '0', 'border-radius': '8px',
    padding: '14px 18px', cursor: 'pointer', 'box-shadow': '0 2px 10px rgb(0 0 0 / .3)',
  });
  button.type = 'button';
  button.textContent = 'Add to ticket';
  root.append(button);
  const show = (el, on) => el.style.setProperty('display', on ? 'block' : 'none', 'important');
  let frame = null;
  let waiting = null;

  function close() {
    clearTimeout(waiting);
    frame?.remove();
    frame = null;
    show(button, true);
    button.focus();
  }

  function open() {
    if (frame) return;
    frame = styled('iframe', {
      display: 'block', width: 'min(420px, calc(100vw - 40px))', height: 'min(680px, calc(100vh - 40px))', border: '0',
      'border-radius': '10px', 'box-shadow': '0 4px 24px rgb(0 0 0 / .35)', background: '#fff', 'color-scheme': 'light',
    });
    frame.title = 'Add to ticket';
    frame.src = api.runtime.getURL('ui/panel.html');
    root.append(frame);
    show(button, false);
    // If the site's own rules block the frame, use a separate window instead.
    waiting = setTimeout(() => {
      close();
      api.runtime.sendMessage({ type: 'openWindow' });
    }, 4000);
  }

  function refresh() {
    const listing = Boolean(find(location.href));
    show(host, listing);
    if (!listing && frame) close();
  }

  button.addEventListener('click', (event) => {
    if (event.isTrusted) open();
  });

  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (message.type === 'readPart') {
      clearTimeout(waiting);
      respond(read(document, location.href));
    } else if (message.type === 'closePanel') {
      if (frame) close();
    } else if (message.type === 'openPanel') {
      if (find(location.href)) open();
    }
  });

  document.documentElement.append(host);
  refresh();
  // Both shops can swap the product without loading a new page.
  let seen = location.href;
  setInterval(() => {
    if (location.href === seen) return;
    seen = location.href;
    refresh();
  }, 1000);
})();
