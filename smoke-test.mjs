import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const extension = fileURLToPath(new URL('.', import.meta.url));
const profile = await mkdtemp(path.join(os.tmpdir(), 'cookie-dismiss-test-'));
const banner = (id, controls, copy = 'We use cookies.') => `<aside id="${id}" style="position:fixed;bottom:0;background:#ddd;padding:20px"><p>${copy}</p>${controls}</aside>`;
const reject = (id, label = 'Reject all') => `<button id="${id}" onclick="window.rejected++;this.closest('aside').remove()">${label}</button>`;
const accept = '<button onclick="window.accepted++">Accept all</button>';
const frameworkTests = [
  ['OneTrust', '#onetrust-banner-sdk', banner('onetrust-banner-sdk', reject('onetrust-reject-all-handler') + accept)],
  ['Cookiebot', '#CybotCookiebotDialog', banner('CybotCookiebotDialog', reject('CybotCookiebotDialogBodyButtonDecline', 'Only necessary cookies') + accept)],
  ['Quantcast', '.qc-cmp2-summary', `<div class="qc-cmp2-container">${banner('quantcast', reject('choice') + accept).replace('<aside ', '<aside class="qc-cmp2-summary" ')}</div>`],
  ['Didomi', '#didomi-notice', banner('didomi-notice', reject('didomi-notice-disagree-button', 'Tout refuser') + accept)],
  ['TrustArc', '#truste-consent-track', banner('truste-consent-track', reject('decline', 'Decline all cookies') + accept)],
  ['Osano', '.osano-cm-dialog', banner('osano', reject('deny') + accept).replace('<aside ', '<aside class="osano-cm-dialog" ').replace('id="deny"', 'id="deny" class="osano-cm-deny"')],
  ['Generic', '#cookie-banner', banner('cookie-banner', reject('generic', 'Nur notwendige Cookies') + accept)],
];
const pages = new Map(frameworkTests.map(([name, , body]) => [name, body]));
pages.set('cosmetic', banner('cookie-banner', accept));
pages.set('gate', banner('cookie-banner', accept + reject('reject'), 'We use cookies. Subscribe to continue.'));
pages.set('frame', banner('truste-consent-track', '<iframe title="Consent" srcdoc="Consent page"></iframe>' + accept));
pages.set('ineffective', banner('cookie-banner', '<button onclick="window.rejected++">Reject all</button>' + accept));
pages.set('unsafe', banner('cookie-banner', `<form>${accept}</form>`));
pages.set('late', `<script>setTimeout(() => document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(banner('cookie-banner', reject('late') + accept))}), 450)</script>`);
pages.set('overlay', `<div id="onetrust-consent-sdk"><div class="onetrust-pc-dark-filter" style="position:fixed;inset:0;background:#0004"></div>${banner('onetrust-banner-sdk', accept)}</div>`);

const server = http.createServer((req, res) => {
  const name = req.url.slice(1);
  res.setHeader('content-type', 'text/html; charset=utf-8');
  if (name === 'showcase') { res.end(demo); return; }
  const locked = name === 'overlay' ? ' style="overflow:hidden"' : '';
  res.end(`<!doctype html><body${locked}><main style="height:180vh"><button id="unrelated" onclick="window.accepted++">Accept all</button></main><script>window.rejected=0;window.accepted=0</script>${pages.get(name) || ''}`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const demo = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Weekend Journal | Local demo</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f3ed;color:#22382e;font:18px/1.5 system-ui,sans-serif}
header,main{width:min(88%,850px);margin:auto}header{padding:26px 0;border-bottom:1px solid #c9c6b7;font-weight:700}
main{padding:52px 0 160px}.eyebrow{font-size:14px;text-transform:uppercase;letter-spacing:.2em;color:#51614f}
h1{font:58px/1.04 Georgia,serif;max-width:650px;margin:20px 0}.intro{max-width:570px}
.panel{margin-top:28px;padding:24px 28px;border:1px solid #c9c6b7;background:#ebece0;border-radius:14px}.panel h2{margin:0}
aside{position:fixed;bottom:20px;left:6%;right:6%;padding:22px 26px;background:#22382e;color:white;border-radius:14px;box-shadow:0 10px 28px #22382e45}
aside p{margin:0 0 12px}button{border:1px solid #9caa9f;border-radius:8px;background:#36584a;color:white;padding:8px 12px;font:inherit;margin-right:8px}
</style><header>Weekend Journal</header><main><p class="eyebrow">Local demo page</p><h1>A small guide to going outside</h1><p class="intro">A quiet start, a nearby green space and a little time with nothing on the calendar.</p><div class="panel"><h2>Take the longer path</h2><p>Pick a route you know, then make a turn you usually pass.</p></div></main>
<aside id="cookie-banner"><p>We use cookies. Choose whether to allow optional cookies.</p><button onclick="window.rejected=true;this.closest('aside').remove()">Reject all</button><button>Accept all</button></aside></html>`;

const base = `http://127.0.0.1:${server.address().port}`;
const chrome = spawn(process.env.CHROME || 'google-chrome', [
  '--headless=new', '--no-sandbox', '--no-first-run', '--no-default-browser-check', '--remote-debugging-pipe',
  '--enable-unsafe-extension-debugging', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: ['ignore', 'ignore', process.env.DEBUG_CHROME ? 'inherit' : 'ignore', 'pipe', 'pipe'] });

async function until(get, label) {
  for (let i = 0; i < 70; i++) {
    try { const value = await get(); if (value) return value; } catch { /* Target may be navigating. */ }
    await wait(100);
  }
  throw new Error(`Timed out: ${label}`);
}
let nextId = 0;
const awaiting = new Map();
let buffer = '';
chrome.stdio[4].setEncoding('utf8');
chrome.stdio[4].on('data', data => {
  const messages = (buffer + data).split('\0');
  buffer = messages.pop();
  for (const raw of messages) {
    const message = JSON.parse(raw);
    const pending = awaiting.get(message.id);
    if (!pending) continue;
    awaiting.delete(message.id);
    clearTimeout(pending.timeout);
    if (message.error) pending.reject(new Error(message.error.message));
    else pending.resolve(message.result);
  }
});
function send(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timeout = setTimeout(() => {
      awaiting.delete(id);
      reject(new Error(`Chrome did not answer ${method}`));
    }, 7000);
    awaiting.set(id, { resolve, reject, timeout });
    chrome.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });
}
async function connect(target) {
  const { sessionId } = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  return { send: (method, params) => send(method, params, sessionId) };
}
async function evaluate(tab, expression) {
  const result = await tab.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}

let tab;
let popupTab;
try {
  const { id: extensionId } = await send('Extensions.loadUnpacked', { path: extension });
  const targets = async () => (await send('Target.getTargets')).targetInfos;
  const page = await until(async () => (await targets()).find(t => t.type === 'page'), 'test tab');
  tab = await connect(page);
  const visit = async name => {
    await tab.send('Page.navigate', { url: `${base}/${name}` });
    await until(() => evaluate(tab, `location.pathname === '/${name}' && document.readyState === 'complete'`), name);
  };
  for (const [name, selector] of frameworkTests) {
    await visit(name);
    await until(() => evaluate(tab, 'window.rejected === 1'), `${name} rejects`);
    assert.equal(await evaluate(tab, 'window.accepted'), 0);
    assert.equal(await evaluate(tab, `!!document.querySelector(${JSON.stringify(selector)})`), false);
  }
  await visit('late');
  await until(() => evaluate(tab, 'window.rejected === 1'), 'late SPA banner');
  await visit('cosmetic');
  await until(() => evaluate(tab, "getComputedStyle(document.querySelector('#cookie-banner')).display === 'none'"), 'cosmetic hide');
  assert.equal(await evaluate(tab, 'window.accepted'), 0);
  for (const name of ['gate', 'frame', 'unsafe', 'ineffective']) {
    await visit(name);
    await wait(1050);
    assert.equal(await evaluate(tab, "getComputedStyle(document.querySelector('aside')).display !== 'none'"), true, name);
    assert.equal(await evaluate(tab, 'window.accepted'), 0, name);
    assert.equal(await evaluate(tab, 'window.rejected'), name === 'ineffective' ? 1 : 0, name);
  }
  await visit('overlay');
  await until(() => evaluate(tab, "getComputedStyle(document.body).overflowY === 'auto' && getComputedStyle(document.querySelector('.onetrust-pc-dark-filter')).display === 'none'"), 'known scroll lock restored');
  const popup = `chrome-extension://${extensionId}/popup.html`;
  const popupTarget = await send('Target.createTarget', { url: popup, background: true });
  popupTab = await connect(popupTarget);
  await until(() => evaluate(popupTab, "document.readyState === 'complete' && !!chrome.storage?.local"), 'extension controls');
  const expected = frameworkTests.length + 3;
  await until(() => evaluate(popupTab, `chrome.storage.local.get('handledTotal').then(v => v.handledTotal === ${expected})`), 'persistent count');
  await evaluate(popupTab, "chrome.storage.local.set({disabledSites:['127.0.0.1']})");
  await until(() => evaluate(tab, "getComputedStyle(document.querySelector('aside')).display !== 'none' && getComputedStyle(document.body).overflowY === 'hidden'"), 'disable restores banner and lock');
  await visit('OneTrust');
  await wait(400);
  assert.equal(await evaluate(tab, 'window.rejected'), 0, 'per-site disable remains in effect after navigation');
  await evaluate(popupTab, 'chrome.storage.local.set({disabledSites:[]})');
  await until(() => evaluate(tab, 'window.rejected === 1'), 'enable handles an existing banner');
  await until(() => evaluate(popupTab, `chrome.storage.local.get('handledTotal').then(v => v.handledTotal === ${expected + 1})`), 'count after re-enable');
  if (process.env.SHOWCASE) {
    const out = process.env.SHOWCASE;
    await evaluate(popupTab, "chrome.storage.local.set({disabledSites:['127.0.0.1']})");
    await tab.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 630, deviceScaleFactor: 1, mobile: false });
    await visit('showcase');
    async function save(target, filename) {
      const image = await target.send('Page.captureScreenshot', { format: 'png' });
      await writeFile(path.join(out, filename), Buffer.from(image.data, 'base64'));
    }
    await save(tab, 'before.png');
    await evaluate(popupTab, 'chrome.storage.local.set({disabledSites:[]})');
    await until(() => evaluate(tab, 'window.rejected'), 'showcase rejects');
    await save(tab, 'after.png');
    await tab.send('Page.bringToFront');
    await evaluate(popupTab, 'initialise()');
    await until(() => evaluate(popupTab, "!document.querySelector('#enabled').disabled && document.querySelector('#site').textContent === '127.0.0.1'"), 'active website in popup');
    await popupTab.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 330, deviceScaleFactor: 1, mobile: false });
    await save(popupTab, 'popup.png');
  }
  await popupTab.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 330, deviceScaleFactor: 1, mobile: false });
  if (!process.env.SHOWCASE) await until(() => evaluate(popupTab, `document.querySelector('#count')?.textContent === '${expected + 1}'`), 'popup count');
  if (process.env.SCREENSHOT) {
    const image = await popupTab.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(process.env.SCREENSHOT, Buffer.from(image.data, 'base64'));
  }
  console.log('Passed: seven framework/selector fixtures, delayed banner, cosmetic hide, gate/frame/unsafe skips, failed rejection, scroll lock, per-site toggle and popup count.');
} finally {
  server.closeAllConnections();
  server.close();
  if (chrome.exitCode === null && chrome.signalCode === null) {
    const exited = new Promise(resolve => chrome.once('exit', resolve));
    chrome.kill();
    await exited;
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
