import { getHidden, getSettings, hostOf, matchesHost, siteName } from './settings.js';

const $ = (id) => document.getElementById(id);
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const fullHost = hostOf(tab?.url);
const host = fullHost && siteName(fullHost);
let settings = await getSettings();

// Also drops any parent domain that covers this host.
const without = (names) => names.filter((n) => host !== n && !host.endsWith('.' + n));

function render() {
  $('enabled').checked = settings.enabled;
  $('site').checked = !!host && settings.enabled && !matchesHost(host, settings.paused);
  $('site').disabled = !host || !settings.enabled;
  $('strict').checked = $('site').checked && matchesHost(host, settings.strict);
  $('strict').disabled = !$('site').checked;
  $('pick').disabled = !$('site').checked;
  $('host').textContent = host ?? 'Not available on this page';
}

async function save(change) {
  settings = { ...settings, ...change };
  render();
  await chrome.storage.local.set(settings);
  const result = await chrome.runtime.sendMessage({ type: 'apply-settings' });
  if (!result?.ok) {
    $('status').textContent = `Could not update blocking: ${result?.error ?? 'no response'}`;
    return;
  }
  if (host) await chrome.tabs.reload(tab.id);
}

$('enabled').addEventListener('change', (e) => save({ enabled: e.target.checked }));
$('site').addEventListener('change', (e) => {
  save({ paused: e.target.checked ? without(settings.paused) : [...without(settings.paused), host] });
});
$('strict').addEventListener('change', (e) => {
  save({ strict: e.target.checked ? [...without(settings.strict), host] : without(settings.strict) });
});

$('pick').addEventListener('click', async () => {
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/picker.js'] });
    window.close();
  } catch (e) {
    $('status').textContent = `Could not start on this page: ${e.message}`;
  }
});

async function renderBoxes() {
  const entries = Object.entries(await getHidden())
    .filter(([name]) => host && matchesHost(host, [name]))
    .flatMap(([name, list]) => list.map((entry) => ({ name, ...entry })));
  $('hidden-boxes').hidden = !entries.length;
  $('boxes').replaceChildren(...entries.map(({ name, selector, label }) => {
    const item = document.createElement('li');
    const text = document.createElement('span');
    const show = document.createElement('button');
    text.textContent = label;
    text.title = selector;
    show.textContent = 'Show';
    show.setAttribute('aria-label', `Show again: ${label}`);
    show.addEventListener('click', async () => {
      const hidden = await getHidden();
      hidden[name] = (hidden[name] ?? []).filter((e) => e.selector !== selector);
      if (!hidden[name].length) delete hidden[name];
      await chrome.storage.local.set({ hidden });
      await renderBoxes();
      await chrome.tabs.reload(tab.id);
    });
    item.append(text, show);
    return item;
  }));
}

render();
await renderBoxes();

if (tab) {
  const key = `popups:${tab.id}`;
  const { [key]: popups = 0 } = await chrome.storage.session.get(key);
  $('popups').textContent = popups;
  try {
    const { rulesMatchedInfo } = await chrome.declarativeNetRequest.getMatchedRules({ tabId: tab.id });
    const blocking = await fetch(chrome.runtime.getURL('generated/rules.json')).then((r) => r.json());
    const ids = new Set(blocking.filter((r) => r.action.type === 'block').map((r) => r.id));
    $('ads').textContent = rulesMatchedInfo
      .filter(({ rule }) => rule.rulesetId === 'ads' && ids.has(rule.ruleId)).length;
  } catch {
    $('ads').textContent = '–'; // Chrome limits how often this can be read
  }
}
