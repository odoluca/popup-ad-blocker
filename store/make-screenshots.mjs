// Takes the store screenshots (1280x800) of the real extension on a demo page.
// Usage: node store/make-screenshots.mjs   (set CHROME to override the browser path)
import { spawn } from 'node:child_process';
import http from 'node:http';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const SITE = 'http://dailyexample.test';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const adScripts = ['securepubads.g.doubleclick.net/tag/js/gpt.js', 'pagead2.googlesyndication.com/pagead/js/adsbygoogle.js',
  'www.google-analytics.com/analytics.js', 'static.hotjar.com/c/hotjar-1.js', 'cdn.taboola.com/libtrc/x/loader.js',
  'widgets.outbrain.com/outbrain.js', 'static.criteo.net/js/ld/ld.js'];
const PAGE = `<!doctype html><meta charset=utf-8><title>Daily Example</title><style>
*{box-sizing:border-box}body{margin:0;font:17px/1.55 Georgia,serif;color:#1d1d1f;background:#fff}
header{padding:20px 48px;border-bottom:1px solid #ddd;font-size:30px;font-weight:700}
main{display:grid;grid-template-columns:1fr 280px;gap:40px;padding:28px 48px}
h1{font-size:34px;line-height:1.2;margin:0 0 14px}p{margin:0 0 14px}
.pic{height:210px;border-radius:4px;background:linear-gradient(#9cc4dd,#dfeaf0 60%,#6e8f73 60%,#4f7257);margin-bottom:18px}
#offer{background:#fff3cf;border:1px solid #e4c767;border-radius:6px;padding:20px;font-family:system-ui;font-size:15px}
#offer b{display:block;font-size:20px;margin-bottom:6px}aside h2{font-size:18px;margin:26px 0 8px}aside a{display:block;color:#1d1d1f;margin-bottom:10px}
</style><header>Daily Example</header><main><article><h1>Harbour path reopens after a year of repairs</h1><div class=pic></div>
<p>Walkers returned to the harbour path this morning, a year after winter storms washed away part of the sea wall.</p>
<p>The new wall is half a metre higher, and the path has been widened so that cyclists and walkers no longer have to share one narrow strip.</p>
<p>The lighthouse end stays closed until spring while the railings are replaced.</p></article>
<aside><div id=offer><b>Join our newsletter</b>Get every story in your inbox. Sign up today and never miss an update.</div>
<h2>Also today</h2><a>Library extends its weekend hours</a><a>Market moves to the old station</a><a>Rain expected by Thursday</a></aside></main>
${adScripts.map((s) => `<script src="http://${s}"></script>`).join('')}`;

const server = http.createServer((q, s) => {
  const page = q.headers.host === 'dailyexample.test';
  s.setHeader('content-type', page ? 'text/html' : 'text/javascript');
  s.end(page ? PAGE : '');
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));

const profile = await mkdtemp(path.join(tmpdir(), 'adblock-shots-'));
const copy = await mkdtemp(path.join(tmpdir(), 'adblock-ext-'));
for (const item of ['src', 'generated', 'icons']) await cp(path.join(ROOT, item), path.join(copy, item), { recursive: true });
// Outside the toolbar, reading the real blocked count needs one more permission.
const manifest = JSON.parse(await readFile(path.join(ROOT, 'manifest.json')));
manifest.permissions.push('declarativeNetRequestFeedback');
await writeFile(path.join(copy, 'manifest.json'), JSON.stringify(manifest));

const chrome = spawn(CHROME, ['--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-pipe',
  '--enable-unsafe-extension-debugging', '--no-first-run', '--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable',
  `--host-resolver-rules=MAP * 127.0.0.1:${server.address().port}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
let seq = 0, buffer = '';
const waiting = new Map();
chrome.stdio[4].on('data', (d) => {
  buffer += d;
  let end;
  while ((end = buffer.indexOf('\0')) !== -1) {
    const m = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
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
const run = async (session, expression) => {
  const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const open = async (width, height, scheme = 'light') => {
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
  const s = (await cdp('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  await cdp('Page.enable', {}, s);
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false }, s);
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] }, s);
  return s;
};
const shot = async (s) => (await cdp('Page.captureScreenshot', {}, s)).data;

let ok = true;
try {
  const { id } = await cdp('Extensions.loadUnpacked', { path: copy });
  await sleep(2500);
  const page = await open(1120, 620);
  await cdp('Page.navigate', { url: `${SITE}/` }, page);
  await sleep(1500);
  const ui = await open(302, 370);
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `if (globalThis.chrome?.tabs) {
    const q = chrome.tabs.query.bind(chrome.tabs); window.close = () => {};
    chrome.tabs.query = async () => (await q({})).filter((t) => t.url?.startsWith('${SITE}')); }` }, ui);
  const popup = async () => {
    await cdp('Page.navigate', { url: `chrome-extension://${id}/src/popup.html` }, ui);
    await sleep(900);
    const height = await run(ui, 'Math.ceil(document.body.getBoundingClientRect().height)');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 302, height, deviceScaleFactor: 2, mobile: false }, ui);
    return shot(ui);
  };
  const plain = await shot(page), first = await popup();

  await run(ui, `document.getElementById('pick').click()`);
  await sleep(500);
  const at = await run(page, `(()=>{const r=document.getElementById('offer').getBoundingClientRect();return{x:r.x+8,y:r.y+8}})()`);
  for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 }, page);
  await sleep(400);
  const picking = await shot(page);

  await run(ui, `document.getElementById('strict').click()`);
  await sleep(1800);
  const strictPage = await shot(page), strict = await popup();

  const frame = await open(1280, 800);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }, frame);
  const compose = async (name, title, screen, panel) => {
    const html = `<!doctype html><meta charset=utf-8><style>*{box-sizing:border-box}body{margin:0;width:1280px;height:800px;overflow:hidden;background:#f3e9e7;font-family:system-ui;position:relative}
      h1{margin:0;padding:42px 80px 0;font-size:40px;line-height:1.2;color:#2a1412;letter-spacing:-.01em}
      .page{position:absolute;left:80px;top:130px;width:1120px;height:620px;border-radius:10px;box-shadow:0 10px 40px #2a141230}
      .panel{position:absolute;right:104px;top:150px;width:302px;border-radius:10px;box-shadow:0 8px 34px #0006,0 0 0 1px #0002}</style>
      <h1>${title}</h1><img class=page src="data:image/png;base64,${screen}">${panel ? `<img class=panel src="data:image/png;base64,${panel}">` : ''}`;
    const { frameTree } = await cdp('Page.getFrameTree', {}, frame);
    await cdp('Page.setDocumentContent', { frameId: frameTree.frame.id, html }, frame);
    await run(frame, 'Promise.all([...document.images].map((i) => i.decode())).then(() => true)');
    await writeFile(path.join(HERE, `${name}.png`), Buffer.from(await shot(frame), 'base64'));
  };
  await compose('1-blocking', 'Blocks ads, trackers and popups', plain, first);
  await compose('2-hide-a-box', 'Hide any box, and it stays hidden', picking);
  await compose('3-strict-mode', 'Strict mode for sites that keep opening ads', strictPage, strict);
  console.log('Saved 3 screenshots in store/');
} catch (e) {
  ok = false;
  console.error(e.message);
} finally {
  await cdp('Browser.close').catch(() => chrome.kill());
  server.closeAllConnections();
  server.close();
  await sleep(800);
  for (const dir of [profile, copy]) await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }).catch(() => {});
}
process.exit(ok ? 0 : 1);
