// Links the in-page popup guard to the extension: tells it when the site is
// paused, and reports blocked popups. Content scripts cannot import modules.
(async () => {
  // After the extension reloads or updates, tabs that were already open keep
  // this old copy, and every chrome.* call in it throws. Refreshing the tab
  // replaces it, so there is nothing to report.
  const send = async (message) => {
    try { await chrome.runtime.sendMessage(message); } catch { /* extension reloaded */ }
  };

  document.addEventListener('adblock:popup', () => {
    send({ type: 'popup-blocked' });
  });

  // Note which link the user pressed, before the page can swap its address, so
  // the new tab is not mistaken for a popup.
  if (window === window.top) {
    addEventListener('pointerdown', (e) => {
      if (!e.isTrusted) return;
      const target = e.composedPath()[0];
      const link = target instanceof Element ? target.closest('a[href]') : null;
      send({ type: 'link-pressed', host: link?.hostname || null, menu: !!link && e.button === 2 });
    }, true);
  }

  let settings;
  try {
    settings = await chrome.storage.local.get({ enabled: true, paused: [], strict: [] });
  } catch { return; /* extension reloaded */ }
  const { enabled, paused, strict } = settings;
  const ancestors = location.ancestorOrigins;
  const top = ancestors.length ? ancestors[ancestors.length - 1] : location.origin;
  let host = '';
  try { host = new URL(top).hostname; } catch { /* opaque origin */ }
  const listed = (names) => names.some((n) => host === n || host.endsWith('.' + n));
  if (!enabled || listed(paused)) document.dispatchEvent(new Event('adblock:pause'));
  else if (listed(strict)) document.dispatchEvent(new Event('adblock:strict'));
})();
