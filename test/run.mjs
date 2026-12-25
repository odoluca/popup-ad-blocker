// End-to-end test in real Chrome with a temporary profile. All hostnames
// resolve to a local server, so nothing touches the network.
// Usage: node test/run.mjs [page|embed|controls|picker|adlinks|strict|reload]   (set CHROME to override the browser path)
import { spawn } from 'node:child_process';
import http from 'node:http';
import { cp, mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const GROUPS = ['page', 'embed', 'controls', 'picker', 'adlinks', 'strict', 'reload'];
const group = process.argv[2];
if (!group) { // run every group at once, each in its own browser
  const codes = await Promise.all(GROUPS.map((g) => new Promise((done) => {
    let out = '';
    const p = spawn(process.execPath, [fileURLToPath(import.meta.url), g]);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => { console.log(`== ${g}\n${out}`); done(code); });
  })));
  process.exit(codes.some(Boolean) ? 1 : 0);
}
if (!GROUPS.includes(group)) throw new Error(`Unknown group: ${group}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const popupHost = JSON.parse(await readFile(path.join(ROOT, 'generated/popups.json'))).popupHosts[0];

const PAGE = `<!doctype html><meta charset=utf-8><title>t</title>
<style>button,a.b,#plain{position:absolute;left:10px;width:200px;height:24px}</style>
<div id="AD_300">ad</div><p id="content">content</p>
<button id="login" style="top:100px">Login</button>
<button id="multi" style="top:130px">Multi</button>
<a class=b id="link" style="top:160px" href="http://other.test/x" target=_blank>Link</a>
<div id="plain" style="top:190px">Text</div>
<button id="scripted" style="top:220px">Scripted</button>
<button id="adhost" style="top:250px">Ad host</button>
<button id="redirect" style="top:280px">Redirect</button>
<button id="overlay" style="top:310px">Overlay</button>
<script>
const on=(id,f)=>document.getElementById(id).onclick=f;
on('login',()=>{window.r=!!open('http://login.test/')});
on('multi',()=>{open('http://login.test/');open('http://spam.test/')});
document.addEventListener('click',e=>{if(['link','plain'].includes(e.target.id))open('http://spam.test/')});
on('scripted',()=>{for(let i=0;i<2;i++){const a=document.createElement('a');a.href='http://spam.test/'+i;a.target='_blank';a.click()}});
on('adhost',()=>open('http://${popupHost}/'));
on('redirect',()=>{const w=open('about:blank');setTimeout(()=>{w.location='http://${popupHost}/'},300)});
on('overlay',()=>{const a=document.createElement('a');a.href='http://spam.test/';a.target='_blank';a.id='ov';a.style='position:fixed;inset:0;z-index:9999';document.body.append(a)});
</script>
<script src="http://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>
<script src="http://cdn.test/lib.js"></script>`;
// A video player embedded from another site, as on streaming pages.
const PLAYER = `<!doctype html><style>body{margin:0}div,button,a{position:absolute;left:10px;width:200px;height:24px;cursor:pointer}</style>
<div id="play" style="top:10px">Play</div><button id="blank" style="top:40px">Blank</button>
<button id="own" style="top:70px">Own</button><a id="real" style="top:100px" href="http://other.test/" target=_blank>Real</a>
<button id="frame" style="top:130px">Frame</button><button id="anchor" style="top:160px">Anchor</button>
<script>
const on=(id,f)=>document.getElementById(id).onclick=f;
on('play',()=>open('http://spam.test/'));
on('blank',()=>{const w=open('about:blank');if(w)w.location='http://spam.test/'});
on('own',()=>open('http://player.test/full'));
on('frame',()=>{const f=document.createElement('iframe');document.body.append(f);f.contentWindow.open('http://spam.test/')});
on('anchor',()=>{const a=document.createElement('a');a.href='http://spam.test/';a.target='_blank';document.body.append(a);a.click()});
</script>`;
const EMBED = `<!doctype html><style>body{margin:0}</style><iframe src="http://player.test/e" style="border:0;width:609px;height:342px"></iframe>
<button id="signed" style="position:absolute;left:10px;top:400px;width:200px;height:24px" onclick="window.open('http://rotating.test/cx/abc?md=eyJ1YWgiOnt9fQ&pr=x')">Signed</button>`;
const SHOP = `<!doctype html><style>div.box{height:60px;width:300px;margin:10px;background:#cde}</style>
<div id="list"><div class="box" id="keep1">Keep one</div><div class="box" id="promo-98431"><a id="inner" href="/clicked">Buy now</a></div><div class="box" id="keep2">Keep two</div></div>
<script>document.addEventListener('click',()=>{window.pageClicked=true})</script>`;
const LINKS = `<!doctype html><style>button{display:block;width:200px;height:24px;margin:6px}</style>
<button id="pattern" onclick="window.open('http://fresh.test/afu.php?zoneid=1')">a</button>
<button id="listed" onclick="window.open('http://anym8.com/x')">b</button>
<button id="landing" onclick="window.open('http://redirect.test/')">e</button>
<a id="chosen" href="http://${popupHost}/" target="_blank" style="display:block">A real link you chose</a>
<button id="signed" onclick="window.open('http://rotating.test/065c4906/?b=5423368&campid=4150687&z=2140984&tr=default&ssk=b8abc7185c1ad1b67e50e8cd07db91bd&svar=1798237331&psp=x')">f</button>
<button id="normal" onclick="window.open('http://fresh.test/page.php?id=1')">c</button>
<button id="replace" onclick="location='http://fresh.test/afu.php?zoneid=1'">d</button>`;
const STRICT = `<!doctype html><style>button,a{display:block;width:200px;height:24px;margin:6px}iframe{border:0;width:609px;height:200px}</style>
<button id="login" onclick="window.open('http://login.test/')">a</button>
<button id="blank" onclick="window.open('about:blank')">b</button>
<button id="own" onclick="window.open('http://www.strict.test/own')">c</button>
<a id="newtab" href="http://other.test/" target="_blank">d</a>
<a id="sametab" href="http://other.test/">e</a>
<button id="replace" onclick="location.href='http://spam.test/'">f</button>
<iframe id="embed" src="http://player.test/e"></iframe>`;
const server = http.createServer((q, s) => {
  if (q.headers.host === 'redirect.test') {
    s.writeHead(302, { location: 'http://landing.test/welcome/?source=x&zoneid=12540180' });
    return s.end();
  }
  const js = q.url.endsWith('.js');
  s.setHeader('content-type', js ? 'text/javascript' : 'text/html');
  s.end(js ? `window[${JSON.stringify('loaded_' + q.headers.host)}]=1` : q.headers.host === 'player.test' ? PLAYER : q.headers.host === 'video.test' ? EMBED : q.headers.host === 'shop.test' ? SHOP : q.headers.host === 'links.test' ? LINKS : q.headers.host.endsWith('strict.test') ? STRICT : PAGE);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));

const profile = await mkdtemp(path.join(tmpdir(), 'adblock-test-'));
// Chrome writes compiled rules into the extension folder, so each run loads its
// own copy instead of the one that may be installed in your browser.
const extensionCopy = await mkdtemp(path.join(tmpdir(), 'adblock-ext-'));
for (const item of ['manifest.json', 'src', 'generated', 'icons']) {
  await cp(path.join(ROOT, item), path.join(extensionCopy, item), { recursive: true });
}
const chrome = spawn(CHROME, [
  '--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-pipe',
  '--enable-unsafe-extension-debugging', '--no-first-run', '--no-default-browser-check',
  '--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable',
  `--host-resolver-rules=MAP * 127.0.0.1:${server.address().port}`, '--window-size=900,700', 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

let seq = 0, buffer = '';
const waiting = new Map();
const errors = []; // uncaught errors, content scripts included
chrome.stdio[4].on('data', (d) => {
  buffer += d;
  let end;
  while ((end = buffer.indexOf('\0')) !== -1) {
    const m = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push(d.exception?.description ?? d.text);
    }
    const p = waiting.get(m.id);
    if (p) { waiting.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
  }
});
const cdp = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++seq;
  waiting.set(id, { resolve, reject });
  setTimeout(() => waiting.delete(id) && reject(new Error(`${method} timed out`)), 15000).unref();
  chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
});
const targets = async () => (await cdp('Target.getTargets')).targetInfos;
const attach = async (targetId) => (await cdp('Target.attachToTarget', { targetId, flatten: true })).sessionId;
const run = async (session, expression) => {
  const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};

let failed = 0;
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `: got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`}`);
};

try {
  const { id: ext } = await cdp('Extensions.loadUnpacked', { path: extensionCopy });
  await sleep(2500);
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
  const page = await attach(targetId);
  const load = async (url = 'http://news.test/') => { await cdp('Page.navigate', { url }, page); await sleep(1200); };
  // Clicks an element (or a point), then returns the hosts of the tabs it opened.
  const click = async (id, wait = 900, at, modifiers = 0) => {
    const before = new Set((await targets()).map((t) => t.targetId));
    const { x, y } = at ?? await run(page, `(()=>{const r=document.getElementById('${id}').getBoundingClientRect();return{x:r.x+20,y:r.y+10}})()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, modifiers }, page);
    }
    await sleep(wait);
    const opened = (await targets()).filter((t) => t.type === 'page' && !before.has(t.targetId));
    for (const t of opened) await cdp('Target.closeTarget', { targetId: t.targetId });
    return opened.map((t) => { try { return new URL(t.url).host || t.url; } catch { return t.url; } }).sort();
  };
  const state = () => run(page, `({ad: !!window['loaded_securepubads.g.doubleclick.net'], cdn: !!window['loaded_cdn.test'],
    hidden: getComputedStyle(document.getElementById('AD_300')).display === 'none',
    content: getComputedStyle(document.getElementById('content')).display !== 'none'})`);

  if (group === 'embed') {
    await load('http://video.test/');
    const at = (y) => click(null, 900, { x: 30, y });
    check('player div cannot open an ad', await at(20), []);
    check('player blank window is blocked', await at(50), []);
    check('player may open its own site', await at(80), ['player.test']);
    check('real link in player works', await at(110), ['other.test']);
    check('player cannot use a fresh frame to open an ad', await at(140), []);
    check('player cannot use a scripted link', await at(170), []);
    check('ad link signature closes tab on unknown domain', await click('signed'), []);
  }

  if (group === 'page') {
    await load();
  check('ad script blocked, ad box hidden, site intact', await state(), { ad: false, cdn: true, hidden: true, content: true });
  check('login button may open a window', await click('login'), ['login.test']);
  check('second window from one click is blocked', await click('multi'), ['login.test']);
  check('link opens its target but no popunder', await click('link'), ['other.test']);
  check('clicking plain text opens nothing', await click('plain'), []);
  check('scripted links limited to one', (await click('scripted')).length, 1);
  check('known ad popup tab is closed', await click('adhost'), []);
  check('blank tab redirecting to an ad is closed', await click('redirect', 1500), []);
  await click('overlay');
  check('click-hijacking overlay is blocked', await click('plain'), []);
  check('overlay is removed', await run(page, `!!document.getElementById('ov')`), false);

  }

  const site = group === 'picker' ? 'http://shop.test' : group === 'adlinks' ? 'http://links.test' : group === 'strict' ? 'http://strict.test' : 'http://news.test';
  if (group === 'controls' || group === 'picker' || group === 'adlinks' || group === 'strict' || group === 'reload') {
  await load(site + '/');
  if (group === 'controls') await click('multi');
  // Drive the real toolbar popup page, with news.test as its "active tab".
  const ui = await attach((await cdp('Target.createTarget', { url: 'about:blank' })).targetId);
  await cdp('Page.enable', {}, ui);
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source:
    `if (globalThis.chrome?.tabs) { const q = chrome.tabs.query.bind(chrome.tabs);
      chrome.tabs.query = async () => (await q({})).filter((t) => t.url?.startsWith('${site}')); window.close = () => {}; }` }, ui);
  await cdp('Page.navigate', { url: `chrome-extension://${ext}/src/popup.html` }, ui);
  await sleep(1000);
  const shoot = async (session, name) => {
    if (!process.env.SHOT) return;
    const { data } = await cdp('Page.captureScreenshot', {}, session);
    await writeFile(path.join(process.env.SHOT, `${name}.png`), Buffer.from(data, 'base64'));
  };
  if (group === 'reload') {
    // Tabs that were open when the extension reloads keep the old scripts.
    await cdp('Runtime.enable', {}, page);
    cdp('Runtime.evaluate', { expression: 'chrome.runtime.reload()' }, ui).catch(() => {});
    await sleep(2500);
    await click('link');
    check('old tab still blocks popunders after a reload', await click('plain'), []);
    check('old tab throws no errors after a reload', errors, []);
  }
  if (group === 'strict') {
    const where = () => run(page, 'location.host');
    const toggle = async () => { await run(ui, `document.getElementById('strict').click()`); await sleep(1800); };
    check('off by default: login window opens', await click('login'), ['login.test']);
    await toggle();
    check('strict blocks a button opening another site', await click('login'), []);
    check('strict blocks blank windows', await click('blank'), []);
    check('strict allows the same site', await click('own'), ['www.strict.test']);
    check('strict blocks new-tab links to other sites', await click('newtab'), []);
    check('strict closes ctrl-clicked links to other sites', await click('sametab', 900, undefined, 2), []);
    const frame = await run(page, `(()=>{const r=document.getElementById('embed').getBoundingClientRect();return{x:r.x+30,y:r.y+80}})()`);
    check('strict blocks embedded players completely', await click(null, 900, frame), []);
    await click('replace');
    check('strict stops the page being replaced', await where(), 'strict.test');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 302, height: 360, deviceScaleFactor: 2, mobile: false }, ui);
    await shoot(ui, 'popup-strict');
    await click('sametab');
    check('ordinary same-tab links still work', await where(), 'other.test');
    await load(site + '/');
    await toggle();
    check('turning strict off restores login windows', await click('login'), ['login.test']);
  }
  if (group === 'adlinks') {
    check('ad link pattern on unknown domain is closed', await click('pattern'), []);
    check('listed ad domain is closed', await click('listed'), []);
    check('redirect to a tagged landing page is closed', await click('landing'), []);
    check('signed ad link on unknown domain is closed', await click('signed'), []);
    check('real link to a listed site stays open', await click('chosen'), [popupHost]);
    check('normal new tab stays open', await click('normal'), ['fresh.test']);
    await click('replace');
    const visited = await run(page, `!!document.querySelector('#AD_300')`);
    await load(`http://${popupHost}/`);
    check('listed site opens when visited directly', await run(page, `!!document.querySelector('#AD_300')`), true);
    check('ad cannot replace the page', visited, false);
    await load(site + '/');
    await run(ui, `document.getElementById('site').click()`);
    await sleep(1500);
    check('paused site may open these', [await click('pattern'), await click('listed')], [['fresh.test'], ['anym8.com']]);
  }
  if (group === 'picker') {
    // The picker's controls are in a closed shadow root, so find them via CDP.
    const press = async (id) => {
      const { root } = await cdp('DOM.getDocument', { depth: -1, pierce: true }, page);
      const find = (n) => {
        const a = n.attributes ?? [];
        if (a.some((v, i) => i % 2 === 0 && v === 'id' && a[i + 1] === id)) return n;
        for (const c of [...(n.shadowRoots ?? []), ...(n.children ?? [])]) { const f = find(c); if (f) return f; }
      };
      const node = find(root);
      if (!node) return false;
      const { model: { content: q } } = await cdp('DOM.getBoxModel', { nodeId: node.nodeId }, page);
      await click(null, 500, { x: (q[0] + q[4]) / 2, y: (q[1] + q[5]) / 2 });
      return true;
    };
    const shown = () => run(page, `['keep1','promo-98431','keep2'].map((i) => !!document.getElementById(i).offsetHeight)`);
    const list = () => run(ui, `[...document.querySelectorAll('#boxes span')].map((s) => s.textContent)`);
    const spot = await run(page, `(()=>{const r=document.getElementById('inner').getBoundingClientRect();return{x:r.x+5,y:r.y+5}})()`);

    await run(ui, `document.getElementById('pick').click()`);
    await sleep(500);
    await click(null, 500, spot);
    await press('bigger');
    await shoot(page, 'picker');
    check('picking does not trigger the page', await run(page, `[location.pathname, !!window.pageClicked]`), ['/', false]);
    await press('hide');
    check('chosen box is hidden, neighbours stay', await shown(), [true, false, true]);
    await press('done');
    check('picker closes', await press('done'), false);
    await load(site + '/');
    check('box stays hidden after reload', await shown(), [true, false, true]);
    await cdp('Page.reload', {}, ui);
    await sleep(800);
    check('toolbar popup lists the box', await list(), ['Buy now']);
    await cdp('Emulation.setDeviceMetricsOverride', { width: 302, height: 330, deviceScaleFactor: 2, mobile: false }, ui);
    await shoot(ui, 'popup');
    await run(ui, `document.getElementById('site').click()`);
    await sleep(1500);
    check('pausing the site shows the box', await shown(), [true, true, true]);
    await run(ui, `document.getElementById('site').click()`);
    await sleep(1500);
    check('resuming hides it again', await shown(), [true, false, true]);
    await run(ui, `document.querySelector('#boxes button').click()`);
    await sleep(1500);
    check('Show brings the box back', [await shown(), await list()], [[true, true, true], []]);
  }
  if (group === 'controls') {
  const view = () => run(ui, `({host: document.getElementById('host').textContent, site: document.getElementById('site').checked,
    popups: +document.getElementById('popups').textContent, status: document.getElementById('status').textContent})`);
  check('toolbar popup shows site and counts', await view(), { host: 'news.test', site: true, popups: 1, status: '' });

  const off = { ad: true, cdn: true, hidden: false, content: true };
  await run(ui, `document.getElementById('site').click()`);
  await sleep(2000);
  check('pausing the site restores everything', await state(), off);
  check('popups allowed while paused', (await click('multi')).length > 0 && await click('plain'), ['spam.test']);
  await run(ui, `document.getElementById('site').click()`);
  await sleep(2000);
  check('resuming blocks again', (await state()).ad, false);
  await run(ui, `document.getElementById('enabled').click()`);
  await sleep(2000);
  check('global switch turns everything off', await state(), off);
  await run(ui, `document.getElementById('enabled').click()`);
  await sleep(2000);
  check('global switch turns everything back on', (await state()).ad, false);
  }
  }
} catch (e) {
  failed++;
  console.error('ERROR', e.message);
} finally {
  await cdp('Browser.close').catch(() => chrome.kill());
  server.closeAllConnections();
  server.close();
  await sleep(1000);
  for (const dir of [profile, extensionCopy]) {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(() => {});
  }
}
console.log(failed ? `${failed} failed` : 'All passed');
process.exit(failed ? 1 : 0);
