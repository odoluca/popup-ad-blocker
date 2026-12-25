// Lets the user point at a box and hide it on this site. Injected on demand
// from the toolbar popup.
(() => {
  if (globalThis.adblockPicker) return globalThis.adblockPicker.focus();

  const host = document.createElement('div');
  host.popover = 'manual'; // the top layer sits above any z-index on the page
  host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;display:block!important';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `
    <style>
      #shield { position: fixed; inset: 0; cursor: crosshair; }
      #frame { position: fixed; pointer-events: none; box-sizing: border-box; border: 2px solid #b3261e; background: #b3261e33; border-radius: 3px; }
      #bar { position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; max-width: calc(100vw - 32px); box-sizing: border-box; padding: 10px 12px; border-radius: 10px; background: #202124; color: #fff; font: 14px/1.3 system-ui, sans-serif; box-shadow: 0 4px 20px #0008; }
      #bar.top { bottom: auto; top: 20px; }
      #text { margin-right: 6px; }
      button { font: inherit; color: #fff; background: #46484c; border: 0; border-radius: 6px; padding: 6px 12px; cursor: pointer; white-space: nowrap; }
      button:hover { background: #5a5d62; }
      button:disabled { opacity: .45; cursor: default; }
      button:focus-visible { outline: 2px solid #fff; outline-offset: 1px; }
      #hide { background: #b3261e; }
    </style>
    <div id="shield"></div><div id="frame" hidden></div>
    <div id="bar" role="dialog" aria-label="Hide a box" tabindex="-1">
      <span id="text" role="status">Click the box you want to hide</span>
      <button id="smaller" disabled>Smaller</button>
      <button id="bigger" disabled>Bigger</button>
      <button id="hide" disabled>Hide</button>
      <button id="done">Done</button>
    </div>`;
  const $ = (id) => root.getElementById(id);

  let current = null;  // highlighted element
  let locked = false;  // true once clicked, so the highlight stops following
  let inner = [];      // steps back down after "Bigger"

  const pickable = (el) => el && el !== document.body && el !== document.documentElement;

  function draw() {
    const r = current?.isConnected ? current.getBoundingClientRect() : null;
    $('frame').hidden = !r;
    if (r) Object.assign($('frame').style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    $('hide').disabled = !locked;
    $('bigger').disabled = !locked || !pickable(current?.parentElement);
    $('smaller').disabled = !locked || !inner.length;
  }

  function release(message) {
    current = null;
    locked = false;
    inner = [];
    $('text').textContent = message;
    draw();
  }

  const under = (e) => document.elementsFromPoint(e.clientX, e.clientY).find((el) => el !== host && pickable(el)) ?? null;

  // Shortest selector that matches only this element, avoiding names that look
  // auto-generated because those change between visits.
  function selectorFor(el) {
    const stable = (name) => !/\d{3,}|^[a-z0-9]{0,3}[A-Z0-9_-]{6,}$/.test(name);
    const unique = (s) => document.querySelectorAll(s).length === 1;
    let path = '';
    for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
      const tag = CSS.escape(node.localName);
      const names = [];
      if (node.id && stable(node.id)) names.push(`#${CSS.escape(node.id)}`);
      const classes = [...node.classList].filter(stable).map((c) => `.${CSS.escape(c)}`);
      names.push(...classes.map((c) => tag + c));
      if (classes.length > 1) names.push(tag + classes.join(''));
      const found = names.map((n) => n + path).find(unique);
      if (found) return found;
      const same = [...(node.parentElement?.children ?? [])].filter((c) => c.localName === node.localName);
      path = ` > ${tag}${same.length > 1 ? `:nth-of-type(${same.indexOf(node) + 1})` : ''}${path}`;
    }
    return `html${path}`;
  }

  function describe(el) {
    const text = (el.innerText ?? '').replace(/\s+/g, ' ').trim();
    if (text) return text.length > 40 ? `${text.slice(0, 40)}…` : text;
    const r = el.getBoundingClientRect();
    return `${el.localName === 'img' ? 'Image' : 'Box'}, ${Math.round(r.width)} × ${Math.round(r.height)}`;
  }

  async function hide() {
    if (!locked || !current?.isConnected) return;
    const entry = { selector: selectorFor(current), label: describe(current) };
    $('hide').disabled = true;
    const result = await chrome.runtime.sendMessage({ type: 'hide-box', entry })
      .catch((e) => ({ ok: false, error: e.message }));
    if (result?.ok) release('Hidden. Click another box, or Done');
    else {
      $('text').textContent = `Could not hide it: ${result?.error ?? 'no response'}`;
      draw();
    }
  }

  function close() {
    removeEventListener('keydown', onKey, true);
    removeEventListener('scroll', draw, true);
    removeEventListener('resize', draw);
    host.remove();
    delete globalThis.adblockPicker;
  }

  function onKey(e) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    close();
  }

  const shield = $('shield');
  shield.addEventListener('pointermove', (e) => {
    if (locked) return;
    current = under(e);
    draw();
  });
  shield.addEventListener('click', (e) => {
    current = under(e);
    locked = !!current;
    inner = [];
    $('text').textContent = locked ? 'Hide this box?' : 'Click the box you want to hide';
    // Keep the bar from covering a box at the bottom of the window.
    $('bar').classList.toggle('top', e.clientY > innerHeight - 120);
    draw();
  });
  $('bigger').addEventListener('click', () => { inner.push(current); current = current.parentElement; draw(); });
  $('smaller').addEventListener('click', () => { current = inner.pop(); draw(); });
  $('hide').addEventListener('click', hide);
  $('done').addEventListener('click', close);
  // Keep the page from reacting to clicks meant for the picker.
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'auxclick', 'contextmenu']) {
    root.addEventListener(type, (e) => e.stopPropagation());
  }
  addEventListener('keydown', onKey, true);
  addEventListener('scroll', draw, true);
  addEventListener('resize', draw);

  document.documentElement.append(host);
  host.showPopover();
  $('bar').focus();
  globalThis.adblockPicker = $('bar');
})();
