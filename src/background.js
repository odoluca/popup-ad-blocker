import { getHidden, getSettings, hostOf, isActive, matchesHost, siteName, siteOf } from './settings.js';

const PAUSE_RULE_ID = 1;
const PAUSE_LINKS_RULE_ID = 2;
const WATCH_MS = 10000;

// ---- Network blocking -------------------------------------------------------

async function applySettings() {
  const { enabled, paused } = await getSettings();
  await chrome.declarativeNetRequest.updateEnabledRulesets(
    enabled ? { enableRulesetIds: ['ads'] } : { disableRulesetIds: ['ads'] });
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [PAUSE_RULE_ID, PAUSE_LINKS_RULE_ID],
    addRules: paused.length ? [{
      id: PAUSE_RULE_ID,
      priority: 100,
      action: { type: 'allowAllRequests' },
      condition: { requestDomains: paused, resourceTypes: ['main_frame'] },
    }, { // pages that a paused site opens
      id: PAUSE_LINKS_RULE_ID,
      priority: 100,
      action: { type: 'allow' },
      condition: { initiatorDomains: paused, resourceTypes: ['main_frame'] },
    }] : [],
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.declarativeNetRequest.setExtensionActionOptions({ displayActionCountAsBadgeText: true });
  await chrome.action.setBadgeBackgroundColor({ color: '#b3261e' });
  await applySettings();
});

// The popup waits for this reply so the page reloads with the new rules.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.type === 'apply-settings') {
    applySettings().then(() => reply({ ok: true }), (e) => reply({ ok: false, error: e.message }));
    return true;
  }
  if (message.type === 'hide-box' && sender.tab) {
    hideBox(sender.tab, message.entry).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: e.message }));
    return true;
  }
  if (message.type === 'link-pressed' && sender.tab) clicked.set(sender.tab.id, message);
  if (message.type === 'popup-blocked' && sender.tab) countPopup(sender.tab.id);
});

// ---- Boxes the user hides ---------------------------------------------------

const hideCss = (selectors) => selectors.map((s) => `${s}{display:none!important}`).join('\n');

let saving = Promise.resolve();
function hideBox(tab, entry) {
  const job = saving.then(async () => {
    const host = hostOf(tab.url);
    if (!host) throw new Error('this page is not supported');
    const hidden = await getHidden();
    const list = hidden[siteName(host)] ??= [];
    if (!list.some((e) => e.selector === entry.selector)) list.push(entry);
    await chrome.storage.local.set({ hidden });
    await chrome.scripting.insertCSS({ target: { tabId: tab.id }, origin: 'USER', css: hideCss([entry.selector]) });
  });
  saving = job.catch(() => {});
  return job;
}

// ---- Hiding ad elements -----------------------------------------------------

let cosmetic;
const loadCosmetic = () => cosmetic ??= fetch(chrome.runtime.getURL('generated/cosmetic.json'))
  .then((r) => r.json())
  .then((d) => ({
    ...d,
    noGeneric: new Set(d.noGeneric),
    noCosmetic: new Set(d.noCosmetic),
  }));

// "a.example.com" also matches entries for "example.com" and "example.*"
function lookup(map, host) {
  const parts = host.split('.');
  return parts.flatMap((label, i) => [
    ...(map[parts.slice(i).join('.')] ?? []),
    ...(i < parts.length - 1 ? map[`${label}.*`] ?? [] : []),
  ]);
}

chrome.webNavigation.onCommitted.addListener(async ({ tabId, frameId, url }) => {
  const host = hostOf(url);
  if (!host) return;
  try {
    const [settings, data] = await Promise.all([getSettings(), loadCosmetic()]);
    const topHost = frameId === 0 ? host : hostOf((await chrome.tabs.get(tabId)).url);
    if (!isActive(topHost, settings)) return;

    const target = { tabId, frameIds: [frameId] };
    if (frameId === 0) {
      const chosen = lookup(await getHidden(), host).map((e) => e.selector);
      if (chosen.length) await chrome.scripting.insertCSS({ target, origin: 'USER', css: hideCss(chosen) });
    }
    if (matchesHost(host, data.noCosmetic)) return;
    const useGeneric = frameId === 0 && !matchesHost(host, data.noGeneric);
    const exceptions = new Set(lookup(data.except, host));
    const selectors = [...lookup(data.site, host), ...(useGeneric ? data.conditional : [])]
      .filter((s) => !exceptions.has(s));
    await Promise.all([
      useGeneric && chrome.scripting.insertCSS({ target, origin: 'USER', files: ['generated/generic.css'] }),
      selectors.length && chrome.scripting.insertCSS({ target, origin: 'USER', css: hideCss(selectors) }),
    ]);
  } catch { /* the tab closed, or Chrome protects this page */ }
});

// ---- Closing ad tabs that still got through ---------------------------------

let popups;
const loadPopups = () => popups ??= fetch(chrome.runtime.getURL('generated/popups.json'))
  .then((r) => r.json())
  .then((d) => ({
    hosts: new Set([...d.popupHosts, ...d.adHosts]),
    filters: d.filters.map((f) => ({ ...f, regex: f.regexp ? new RegExp(f.regexp, 'i') : toRegex(f.pattern) })),
  }));

// Filter syntax: "||" start of a domain, "|" either end, "*" anything,
// "^" a separator or the end.
function toRegex(pattern) {
  const start = pattern.startsWith('||') ? '^[a-z-]+://([^/?#]+\\.)?' : pattern.startsWith('|') ? '^' : '';
  const end = pattern.length > 1 && pattern.endsWith('|') ? '$' : '';
  const body = pattern.replace(/^\|{1,2}/, '').replace(/\|$/, '')
    .replace(/[.+?${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\^/g, '(?:[^\\w.%-]|$)');
  return new RegExp(start + body + end, 'i');
}

async function isAdPage(url, openerHost, clickedHost) {
  const { hosts, filters } = await loadPopups();
  const host = hostOf(url);
  const hits = filters.filter((f) => f.regex.test(url) &&
    (!f.on || matchesHost(openerHost, f.on)) && (!f.notOn || !matchesHost(openerHost, f.notOn)) &&
    (!f.thirdParty || !(matchesHost(host, [siteName(openerHost)]) || matchesHost(openerHost, [siteName(host)]))));
  if (hits.some((f) => f.allow)) return false;
  // A listed host is fine when the user clicked a real link to it.
  return hits.length > 0 || (host !== clickedHost && matchesHost(host, hosts));
}

const watched = new Map(); // new tab -> the tab that opened it
const clicked = new Map(); // tab -> the last press in it: { host, menu }

async function closeIfAd(tabId, openerId, url) {
  if (!hostOf(url)) return;
  try {
    const [settings, opener] = await Promise.all([getSettings(), chrome.tabs.get(openerId)]);
    const openerHost = hostOf(opener.url);
    if (!isActive(openerHost, settings)) return;
    const press = clicked.get(openerId);
    // Strict sites may only open other sites through the right-click menu.
    const strict = matchesHost(openerHost, settings.strict) && !press?.menu &&
      siteOf(hostOf(url)) !== siteOf(openerHost);
    if (!strict && !(await isAdPage(url, openerHost, press?.host))) return;
    if (!watched.has(tabId)) return;
    watched.delete(tabId);
    await chrome.tabs.remove(tabId);
    countPopup(openerId);
  } catch { /* one of the tabs is already gone */ }
}

chrome.webNavigation.onCreatedNavigationTarget.addListener(({ tabId, sourceTabId, url }) => {
  watched.set(tabId, sourceTabId);
  setTimeout(() => watched.delete(tabId), WATCH_MS);
  closeIfAd(tabId, sourceTabId, url);
});

// Ad tabs often open blank or bounce through redirects, so check every stop.
for (const event of ['onBeforeNavigate', 'onCommitted', 'onErrorOccurred']) {
  chrome.webNavigation[event].addListener(({ tabId, frameId, url }) => {
    if (frameId === 0 && watched.has(tabId)) closeIfAd(tabId, watched.get(tabId), url);
  });
}

// ---- Popup counter ----------------------------------------------------------

let queue = Promise.resolve();
function countPopup(tabId) {
  queue = queue.then(async () => {
    const key = `popups:${tabId}`;
    const { [key]: count = 0 } = await chrome.storage.session.get(key);
    await chrome.storage.session.set({ [key]: count + 1 });
    await chrome.declarativeNetRequest.setExtensionActionOptions({ tabUpdate: { tabId, increment: 1 } });
  }).catch(() => {});
}

chrome.webNavigation.onBeforeNavigate.addListener(({ tabId, frameId }) => {
  if (frameId === 0) chrome.storage.session.remove(`popups:${tabId}`);
});
chrome.tabs.onRemoved.addListener((tabId) => {
  clicked.delete(tabId);
  chrome.storage.session.remove(`popups:${tabId}`);
});
