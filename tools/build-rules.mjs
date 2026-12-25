// Converts EasyList (ads) and EasyPrivacy (trackers), plus
// tools/extra-filters.txt, into files the extension can use:
//   generated/rules.json     network rules (declarativeNetRequest)
//   generated/generic.css    element hiding that applies to every site
//   generated/cosmetic.json  per-site element hiding, exceptions
//   generated/popups.json    which new tabs are ads
// Usage: node tools/build-rules.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const LISTS = ['easylist', 'easyprivacy'].map((n) => `https://easylist.to/easylist/${n}.txt`);
const OUT = new URL('../generated/', import.meta.url);
const MAX_RULES = 30000; // static rules Chrome guarantees to every extension

const TYPES = {
  script: 'script', image: 'image', stylesheet: 'stylesheet', object: 'object',
  xmlhttprequest: 'xmlhttprequest', subdocument: 'sub_frame', ping: 'ping',
  websocket: 'websocket', media: 'media', font: 'font', other: 'other',
};
const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const ASCII = /^[\x21-\x7e]+$/;

async function loadList(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} returned HTTP ${res.status}`);
  const lines = (await res.text()).split(/\r?\n/);
  if (!lines[0].startsWith('[Adblock')) throw new Error(`${url} is not an Adblock filter list`);
  return lines;
}

const [ads, trackers] = await Promise.all(LISTS.map(loadList));
trackers.push(...(await readFile(new URL('extra-filters.txt', import.meta.url), 'utf8')).split(/\r?\n/));

// People do click search and shopping ads on purpose, and those links pass
// through these domains. Their ads are still blocked inside pages.
const CLICKABLE = new Set(['doubleclick.net', 'googleadservices.com', 'googlesyndication.com']);

const single = [];          // rules needing their own URL pattern
const grouped = new Map();  // identical conditions -> one rule with many domains
const popupHosts = new Set(); // hosts EasyList names as popups
const adHosts = new Set();    // every other host that only serves ads
// Popup link patterns: { allow, pattern or regexp, on, notOn, thirdParty }.
// These cover networks that change domains too often to be listed.
const popupFilters = [
  { regexp: '[?&]md=eyJ1YWgi', thirdParty: true },     // base64 browser fingerprint, {"uah":...
  { regexp: '[?&]zoneid=[0-9]{6,}', thirdParty: true }, // ad placement number
  { regexp: '[?&]ssk=[0-9a-f]{32}&svar=[0-9]{10}', thirdParty: true }, // signed click with a timestamp
];
const noGeneric = new Set();
const noCosmetic = new Set();
const generic = new Set();
const site = {};            // host -> selectors to hide
const except = {};          // host -> selectors to leave alone
let skipped = 0;

const push = (map, key, value) => (Object.hasOwn(map, key) ? map[key] : (map[key] = [])).push(value);

function addCosmetic(domains, isException, selector) {
  if (/:-abp-|:contains\(|:xpath\(|:matches-|:upward\(|:remove\(|:style\(|[{}]/.test(selector)) return void skipped++;
  const names = domains ? domains.toLowerCase().split(',') : [];
  const include = names.filter((d) => !d.startsWith('~'));
  const exclude = names.filter((d) => d.startsWith('~')).map((d) => d.slice(1));
  if (isException) {
    if (!include.length) return void skipped++;
    include.forEach((d) => push(except, d, selector));
    return;
  }
  if (include.length) include.forEach((d) => push(site, d, selector));
  else generic.add(selector);
  exclude.forEach((d) => push(except, d, selector));
}

function addNetwork(line, isAdList) {
  const isException = line.startsWith('@@');
  if (isException) line = line.slice(2);

  // Regex filters are rare and use syntax Chrome's RE2 engine often rejects.
  if (/^\/.*\/(\$|$)/.test(line) && /[\\[\](){}+]/.test(line)) return void skipped++;

  let pattern = line;
  let options = [];
  const dollar = line.lastIndexOf('$');
  if (dollar !== -1) {
    pattern = line.slice(0, dollar);
    options = line.slice(dollar + 1).split(',');
  }
  const pureHost = pattern.match(/^\|\|([^/^*|]+)\^$/)?.[1].toLowerCase();
  const host = pureHost && HOST.test(pureHost) ? pureHost : null;

  const include = [], exclude = [];
  const condition = {};
  let popup = false, wholeDocument = false, hiding = false;

  for (const raw of options) {
    const option = raw.trim();
    const negated = option.startsWith('~');
    const name = negated ? option.slice(1) : option;
    if (TYPES[name]) (negated ? exclude : include).push(TYPES[name]);
    else if (name === 'third-party') condition.domainType = negated ? 'firstParty' : 'thirdParty';
    else if (name === 'match-case') condition.isUrlFilterCaseSensitive = true;
    else if (name === 'popup') popup = !negated;
    else if (name === 'document' && isException) wholeDocument = true;
    else if ((name === 'generichide' || name === 'elemhide') && isException) {
      hiding = true;
      const set = name === 'elemhide' ? noCosmetic : noGeneric;
      const target = pattern.match(/^\|\|([a-z0-9.-]+)/i)?.[1].toLowerCase();
      if (target) set.add(target);
    } else if (name.startsWith('domain=')) {
      const names = name.slice(7).toLowerCase().split('|');
      const yes = names.filter((d) => !d.startsWith('~'));
      const no = names.filter((d) => d.startsWith('~')).map((d) => d.slice(1));
      const okYes = yes.filter((d) => HOST.test(d));
      // Dropping every named site would turn a narrow rule into a global one.
      if (yes.length && !okYes.length) return void skipped++;
      if (no.some((d) => !HOST.test(d))) return void skipped++;
      if (okYes.length) condition.initiatorDomains = okYes.sort();
      if (no.length) condition.excludedInitiatorDomains = no.sort();
    } else return void skipped++;
  }

  if (popup && ASCII.test(pattern) && !pattern.startsWith('||*') && pattern.replace(/[*|^]/g, '')) {
    if (host && !isException && !condition.initiatorDomains && !condition.excludedInitiatorDomains) popupHosts.add(host);
    else popupFilters.push({
      allow: isException || undefined, pattern, on: condition.initiatorDomains,
      notOn: condition.excludedInitiatorDomains, thirdParty: condition.domainType === 'thirdParty' || undefined,
    });
  }
  if (isAdList && host && !isException && !popup && !include.length && !exclude.length &&
    !condition.initiatorDomains && !condition.excludedInitiatorDomains && !CLICKABLE.has(host)) adHosts.add(host);
  if ((popup || hiding) && !include.length && !exclude.length && !wholeDocument) return;

  let action = isException ? 'allow' : 'block';
  if (wholeDocument) {
    action = 'allowAllRequests';
    condition.resourceTypes = ['main_frame', 'sub_frame'];
  } else if (include.length) condition.resourceTypes = [...new Set(include)].sort();
  // Listing exclusions would otherwise start matching top-level pages.
  else if (exclude.length) condition.excludedResourceTypes = ['main_frame', ...new Set(exclude)].sort();

  const priority = isException ? 2 : 1;
  if (host) {
    const key = JSON.stringify([priority, action, Object.entries(condition).sort()]);
    if (!grouped.has(key)) grouped.set(key, { priority, action: { type: action }, condition, hosts: new Set() });
    grouped.get(key).hosts.add(host);
    return;
  }
  if (pattern && (!ASCII.test(pattern) || pattern.startsWith('||*'))) return void skipped++;
  if (!pattern.replace(/[*|^]/g, '') && !condition.initiatorDomains) return void skipped++;
  if (pattern.replace(/[*|]/g, '')) condition.urlFilter = pattern;
  single.push({ priority, action: { type: action }, condition });
}

for (const [raw, isAdList] of [...ads.map((l) => [l, true]), ...trackers.map((l) => [l, false])]) {
  const line = raw.trim();
  if (!line || line.startsWith('!') || line.startsWith('[')) continue;
  const cosmetic = line.match(/^([^#]*?)#(@?)#(.+)$/);
  if (cosmetic) addCosmetic(cosmetic[1], cosmetic[2] === '@', cosmetic[3]);
  else if (/#[@?$%]+#/.test(line)) skipped++;
  else addNetwork(line, isAdList);
}

// Popup link patterns are also blocked as whole pages, for ads that replace the
// current tab. Popup hosts are not: some are sites people visit on purpose.
const pageRule = (allow, condition) => ({
  priority: allow ? 2 : 1, action: { type: allow ? 'allow' : 'block' },
  condition: { ...condition, resourceTypes: ['main_frame'] },
});
const rules = [
  ...popupFilters.map((f) => pageRule(f.allow, {
    ...(f.regexp ? { regexFilter: f.regexp } : { urlFilter: f.pattern }),
    ...(f.on && { initiatorDomains: f.on }), ...(f.notOn && { excludedInitiatorDomains: f.notOn }),
    ...(f.thirdParty && { domainType: 'thirdParty' }),
  })),
  ...[...grouped.values()].map(({ hosts, condition, ...rest }) => (
    { ...rest, condition: { ...condition, requestDomains: [...hosts].sort() } })),
  ...single,
].map((rule, i) => ({ id: i + 1, ...rule }));
if (rules.length > MAX_RULES) throw new Error(`${rules.length} rules exceeds Chrome's limit of ${MAX_RULES}`);

// Generic selectors that some site opts out of can't live in the shared
// stylesheet, so they are applied per page instead.
const excepted = new Set(Object.values(except).flat());
const shared = [...generic].filter((s) => !excepted.has(s));
const conditional = [...generic].filter((s) => excepted.has(s));

await mkdir(OUT, { recursive: true });
await writeFile(new URL('rules.json', OUT), JSON.stringify(rules));
await writeFile(new URL('generic.css', OUT), shared.map((s) => `${s}{display:none!important}`).join('\n'));
await writeFile(new URL('cosmetic.json', OUT), JSON.stringify({
  site, except, conditional,
  noGeneric: [...noGeneric], noCosmetic: [...noCosmetic],
}));
await writeFile(new URL('popups.json', OUT), JSON.stringify({
  popupHosts: [...popupHosts].sort(), adHosts: [...adHosts].sort(), filters: popupFilters,
}));
const domains = [...grouped.values()].filter((g) => g.action.type === 'block').reduce((n, g) => n + g.hosts.size, 0);
console.log(`${rules.length} network rules covering ${domains} ad and tracker domains, ${generic.size} generic + ` +
  `${Object.keys(site).length} site-specific hiding entries, ${popupHosts.size} popup hosts, ${popupFilters.length} popup patterns, ${skipped} filters skipped`);
