// Runs inside the page itself (MAIN world) so it can intercept window.open and
// scripted link clicks before the site's own code gets to use them.
(() => {
  let enabled = true;
  let strict = false; // no new windows to other sites at all, set per site by the user
  document.addEventListener('adblock:pause', () => { enabled = false; });
  document.addEventListener('adblock:strict', () => { strict = true; });

  const nativeOpen = window.open;
  const GESTURE_MS = 5000; // how long Chrome lets one click justify a popup
  const CONTROLS = 'a[href],button,input,select,textarea,label,summary,option,' +
    '[role=button],[role=link],[role=menuitem],[role=option],[role=tab],[onclick]';
  let gesture = null; // { time, control, link, opened }

  function siteOf(host) {
    const parts = host.split('.');
    // example.co.uk style names need three labels, example.com only two.
    const long = parts.length > 2 && parts.at(-1).length === 2 && parts.at(-2).length <= 3;
    return parts.slice(long ? -3 : -2).join('.');
  }

  function parse(url) {
    try { return new URL(url, document.baseURI); } catch { return null; }
  }

  // True inside a frame from another site, such as an embedded video player.
  const topOrigin = [...location.ancestorOrigins].at(-1);
  const embedded = !!topOrigin && siteOf(parse(topOrigin)?.hostname ?? '') !== siteOf(parse(self.origin)?.hostname ?? '');

  const pageSite = siteOf(parse(topOrigin ?? self.origin)?.hostname ?? '');
  const leavesSite = (url) => isWeb(url) && siteOf(url.hostname) !== pageSite;

  const isWeb = (url) => url?.protocol === 'http:' || url?.protocol === 'https:';
  const coverage = (el) => {
    const r = el.getBoundingClientRect();
    const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
    const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    return Math.max(w, 0) * Math.max(h, 0) / (innerWidth * innerHeight || 1);
  };

  addEventListener('pointerdown', (e) => {
    if (!e.isTrusted) return;
    const target = e.composedPath()[0];
    const el = target instanceof Element ? target : null;
    const control = el?.closest(CONTROLS) ||
      (el && getComputedStyle(el).cursor === 'pointer' && coverage(el) < 0.5 ? el : null);
    gesture = { time: Date.now(), control, link: el?.closest('a[href]') ?? null, opened: 0 };
  }, true);

  addEventListener('keydown', (e) => {
    if (!e.isTrusted) return;
    const el = document.activeElement;
    gesture = { time: Date.now(), control: el, link: el?.closest?.('a[href]') ?? null, opened: 0 };
  }, true);

  function shouldBlock(rawUrl) {
    if (!enabled) return false;
    const url = parse(rawUrl || 'about:blank');
    const current = gesture && Date.now() - gesture.time < GESTURE_MS ? gesture : null;
    if (!url) return false;
    const blank = url.protocol === 'about:';
    if (!blank && !isWeb(url)) return false; // blob:, data:, mailto: and so on
    if (strict) return blank || leavesSite(url);
    if (!blank && siteOf(url.hostname) === siteOf(location.hostname)) return false;

    // Without a click Chrome's own popup blocker decides, except in frames,
    // which can borrow a click made elsewhere on the page.
    if (!current) return window !== window.top && !!navigator.userActivation?.isActive;

    // One click may open one window, and only from something clickable.
    if (current.opened > 0 || !current.control) return true;

    // Embedded players are where most popunders come from. They may open their
    // own site or a link the user really clicked, but nothing else.
    if (embedded && !isWeb(current.link && parse(current.link.href))) return true;

    // Clicking a real link should not also open a different site.
    const link = current.link && parse(current.link.href);
    if (isWeb(link)) {
      const samePage = link.href.split('#')[0] === location.href.split('#')[0];
      if (!samePage && (blank || siteOf(link.hostname) !== siteOf(url.hostname))) return true;
    }
    current.opened++;
    return false;
  }

  const report = () => document.dispatchEvent(new Event('adblock:popup'));

  window.open = new Proxy(nativeOpen, {
    apply(target, self, args) {
      if (shouldBlock(args[0] === undefined ? '' : String(args[0]))) {
        report();
        return null; // what a page sees from any popup blocker
      }
      return Reflect.apply(target, self, args);
    },
  });

  const opensWindow = (a) => a.target && !['_self', '_top', '_parent'].includes(a.target.toLowerCase());
  const blockScripted = (a) => a.href && opensWindow(a) && !a.hasAttribute('download') && shouldBlock(a.href);

  // Scripted clicks on links that are not in the page never reach the listener
  // below, so they are caught at the source.
  for (const [proto, name] of [[HTMLElement.prototype, 'click'], [EventTarget.prototype, 'dispatchEvent']]) {
    proto[name] = new Proxy(proto[name], {
      apply(target, self, args) {
        const isClick = name === 'click' || args[0]?.type === 'click';
        if (isClick && self instanceof HTMLAnchorElement && !self.isConnected && blockScripted(self)) {
          report();
          return name === 'click' ? undefined : false;
        }
        return Reflect.apply(target, self, args);
      },
    });
  }

  addEventListener('click', (e) => {
    if (!enabled) return;
    const target = e.composedPath()[0];
    const a = target instanceof Element ? target.closest('a[href]') : null;
    if (!a) return;
    let block = false;
    if (!e.isTrusted) {
      block = blockScripted(a);
    } else {
      // An empty link stretched over the page exists only to hijack clicks.
      const url = parse(a.href);
      const hijack = isWeb(url) && siteOf(url.hostname) !== siteOf(location.hostname) &&
        ['fixed', 'absolute'].includes(getComputedStyle(a).position) &&
        coverage(a) > 0.6 && !a.textContent.trim() && !a.querySelector('img,svg,video,picture');
      if (hijack) {
        block = true;
        a.remove();
      } else if (strict && opensWindow(a) && leavesSite(url)) block = true;
      else if (gesture && opensWindow(a)) gesture.opened++;
    }
    if (block) {
      e.preventDefault();
      e.stopImmediatePropagation();
      report();
    }
  }, true);

  // In strict mode scripts cannot swap this page for another site either.
  // Links and forms the user clicks still work.
  if (window === window.top) {
    window.navigation?.addEventListener('navigate', (e) => {
      if (!enabled || !strict || e.userInitiated || !e.cancelable) return;
      if (e.navigationType !== 'push' && e.navigationType !== 'replace') return;
      if (!leavesSite(parse(e.destination.url))) return;
      e.preventDefault();
      report();
    });
  }
})();
