#!/usr/bin/env node
/**
 * pad-cdp.mjs — proves shell/lib/cluer-pad.js drives the offline titles, with a
 * synthetic standard-mapping pad injected over CDP (no puppeteer/playwright).
 *
 * Serves this collection from 127.0.0.1 (so /shell/lib/cluer-pad.js is the one file
 * every game loads), then runs three titles through the pad:
 *
 *   vaultbreak  keys channel · A starts, D-pad steps, RT fires once per press,
 *               0.18 deadzone, disconnect/reconnect, hint dismiss
 *   nulltrace   GK.pad channel · RT pointer-click starts, A feeds jump
 *   ember-drift GK.pad channel · A starts, left stick reaches GK state
 *
 * Usage: node tests/pad-cdp.mjs [--games=id,id] [--keep]
 * Exit code non-zero if any check fails.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = process.argv.slice(2);
const arg = (n, d) => { const a = args.find((v) => v.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const GAMES = (arg('games', 'vaultbreak,nulltrace,ember-drift')).split(',').map((s) => s.trim());
const EVIDENCE = path.join(ROOT, 'evidence/pad');
const CHROME = process.env.CHROME || [
  `${process.env.HOME}/.local/share/ms-playwright/chromium-1255/chrome-linux64/chrome`,
  `${process.env.HOME}/.cache/ms-playwright`,
].find((p) => fs.existsSync(p));
const PORT = 8794, CDP = 9447;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(EVIDENCE, { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };
/* Static route map, built from disk at startup: a request is a map lookup, never a
 * filesystem path, so the server cannot be walked out of ROOT. */
const ROUTES = new Map();
function indexDir(dir, prefix) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    const url = prefix + '/' + ent.name;
    if (ent.isDirectory()) indexDir(abs, url);
    else ROUTES.set(url, abs);
  }
}
for (const [rel, prefix] of [['shell', '/shell'], ['vendor', '/vendor'], ['catalog', '/catalog'], ['games', '/games']]) indexDir(path.join(ROOT, rel), prefix);
for (const f of ['index.html', 'manifest.webmanifest', 'sw.js']) ROUTES.set('/' + f, path.join(ROOT, f));

const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent((req.url || '/').split('?')[0]); } catch { url = '/'; }
  if (url === '/') url = '/index.html';
  if (url.endsWith('/')) url += 'index.html';
  const file = ROUTES.get(url);
  if (!file) { res.writeHead(404); return res.end('404'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

const PAD_INIT = `(() => {
  const mk = () => { const b = []; for (let i = 0; i < 17; i++) b.push({ pressed: false, touched: false, value: 0 }); return b; };
  window.__padTest = { connected: true, index: 0, mapping: 'standard',
    id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', axes: [0, 0, 0, 0], buttons: mk(), timestamp: 0 };
  navigator.getGamepads = function () { return [window.__padTest]; };
  window.__padSet = function (i, on) { const b = window.__padTest.buttons[i]; b.pressed = !!on; b.touched = !!on; b.value = on ? 1 : 0; };
  window.__padReset = function () { window.__padTest.axes = [0, 0, 0, 0]; for (const b of window.__padTest.buttons) { b.pressed = b.touched = false; b.value = 0; } };
})();`;

const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-port=' + CDP,
  '--user-data-dir=/tmp/aomg-pad-' + process.pid, '--no-first-run', '--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan',
  '--window-size=1280,800', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
for (let i = 0; i < 120; i++) { try { if ((await fetch(`http://127.0.0.1:${CDP}/json/version`)).ok) break; } catch {} await sleep(100); }

class Page {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); }
  static async open(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const p = new Page(ws);
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && p.pending.has(m.id)) { const q = p.pending.get(m.id); p.pending.delete(m.id); m.error ? q.rej(new Error(m.error.message)) : q.res(m.result); } };
    return p;
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); rej(new Error('timeout ' + method)); } }, 30000); });
  }
  async ev(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; }
  async shot(name) { const r = await this.send('Page.captureScreenshot', { format: 'png' }); const f = path.join(EVIDENCE, name + '.png'); fs.writeFileSync(f, Buffer.from(r.data, 'base64')); }
  close() { try { this.ws.close(); } catch {} }
}

async function open(url) {
  const t = await (await fetch(`http://127.0.0.1:${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
  const p = await Page.open(t.webSocketDebuggerUrl);
  await p.send('Page.enable'); await p.send('Runtime.enable');
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: PAD_INIT });
  await p.send('Page.navigate', { url });
  return p;
}
async function waitFor(p, expr, timeout = 20000) { const t = Date.now(); while (Date.now() - t < timeout) { try { if (await p.ev(expr)) return true; } catch {} await sleep(120); } return false; }

const results = [];
const record = (n, pass, note) => { results.push({ name: n, pass, note }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${n} · ${note}`); };
const pad = `(window.CluerPad ? CluerPad.state() : null)`;

if (GAMES.includes('vaultbreak')) {
  const p = await open(`http://127.0.0.1:${PORT}/games/vaultbreak/`);
  if (!(await waitFor(p, `!!(window.__game && __game.state && window.CluerPad)`))) { record('vaultbreak', false, 'did not boot'); }
  else {
    await sleep(400);
    const before = await p.ev(`({ s: __game.state(), pad: ${pad} })`);
    await p.shot('vaultbreak-before');
    await p.ev(`__padSet(0, true)`); await sleep(120); await p.ev(`__padSet(0, false)`); await sleep(400);
    const started = await p.ev(`__game.state()`);
    await p.ev(`__padSet(15, true)`); await sleep(150); await p.ev(`__padSet(15, false)`); await sleep(300);
    const stepped = await p.ev(`__game.state()`);
    await p.ev(`__padTest.axes[0] = 0.12`); await sleep(300);
    const sub = await p.ev(`${pad}.axes.x`);
    await p.ev(`__padTest.axes[0] = 0.92`); await sleep(300);
    const over = await p.ev(`${pad}.axes.x`);
    await p.ev(`__padReset()`); await sleep(200);
    const t0 = (await p.ev(`__game.state()`)).turns;
    await p.ev(`__padSet(7, true)`); await sleep(700); await p.ev(`__padSet(7, false)`); await sleep(400);
    const held = await p.ev(`__game.state()`);
    await p.ev(`window.__padTest.connected = false; window.dispatchEvent(new Event('gamepaddisconnected'))`); await sleep(350);
    const gone = await p.ev(`${pad}`);
    await p.ev(`window.__padTest.connected = true`); await sleep(350);
    const back = await p.ev(`${pad}`);
    await p.shot('vaultbreak-after');
    record('vaultbreak · pad detected', !!before.pad?.connected, JSON.stringify(before.pad));
    record('vaultbreak · A starts', started.mode === 'play', `${before.s.mode} -> ${started.mode}`);
    record('vaultbreak · D-pad steps', stepped.x !== started.x || stepped.y !== started.y, `${started.x},${started.y} -> ${stepped.x},${stepped.y}`);
    record('vaultbreak · deadzone 0.18 holds', sub === 0 && over > 0.8, `0.12 -> ${sub} · 0.92 -> ${over.toFixed(3)}`);
    record('vaultbreak · hold fires once', held.turns === t0 + 1, `turns ${t0} -> ${held.turns}`);
    record('vaultbreak · disconnect releases', gone.connected === false && gone.held.length === 0, JSON.stringify(gone));
    record('vaultbreak · reconnect picks up', back.connected === true, JSON.stringify(back));
    const hint = await p.ev(`(() => { const e = document.getElementById('cluerpad-hint'); return e ? getComputedStyle(e).display : null; })()`);
    await p.ev(`document.querySelector('#cluerpad-hint button').click()`); await sleep(200);
    const dismissed = await p.ev(`(() => { const e = document.getElementById('cluerpad-hint'); return { d: getComputedStyle(e).display, s: localStorage.getItem('cluerpad.hint.dismissed') }; })()`);
    record('vaultbreak · hint dismisses', hint !== 'none' && dismissed.d === 'none' && dismissed.s === '1', `${hint} -> ${dismissed.d}`);
  }
  p.close();
}

if (GAMES.includes('nulltrace')) {
  const p = await open(`http://127.0.0.1:${PORT}/games/nulltrace/`);
  if (!(await waitFor(p, `!!(window.__game && __game.state && window.CluerPad)`))) { record('nulltrace', false, 'did not boot'); }
  else {
    await sleep(400);
    const before = await p.ev(`({ s: __game.state(), pad: ${pad} })`);
    await p.shot('nulltrace-before');
    await p.ev(`__padSet(7, true)`); await sleep(300); await p.ev(`__padSet(7, false)`); await sleep(500);
    const started = await p.ev(`__game.state()`);
    await p.ev(`__padSet(0, true)`); await sleep(250);
    const mid = await p.ev(`({ s: __game.state(), gk: GK.pads[0].state })`);
    await p.ev(`__padSet(0, false)`); await sleep(500);
    await p.shot('nulltrace-after');
    record('nulltrace · pad detected', !!before.pad?.connected, JSON.stringify(before.pad));
    record('nulltrace · RT click starts', started.started === true, `${before.s.started} -> ${started.started}`);
    record('nulltrace · A feeds GK jump', mid.gk.jump === true, 'GK jump=' + mid.gk.jump);
    record('nulltrace · A lifts the hero', mid.s.y > started.y || mid.s.onGround === false, `y ${started.y} -> ${mid.s.y}`);
  }
  p.close();
}

if (GAMES.includes('ember-drift')) {
  const p = await open(`http://127.0.0.1:${PORT}/games/ember-drift/`);
  if (!(await waitFor(p, `!!(window.__game && __game.state && window.CluerPad)`))) { record('ember-drift', false, 'did not boot'); }
  else {
    await sleep(400);
    const before = await p.ev(`({ s: __game.state(), pad: ${pad} })`);
    await p.shot('ember-drift-before');
    await p.ev(`__padSet(0, true)`); await sleep(120); await p.ev(`__padSet(0, false)`); await sleep(600);
    const started = await p.ev(`__game.state()`);
    await p.ev(`__padTest.axes[0] = 0.9`); await sleep(700);
    const held = await p.ev(`({ x: GK.pads[0].state.x, pad: ${pad} })`);
    await p.ev(`__padReset()`); await sleep(300);
    await p.shot('ember-drift-after');
    record('ember-drift · pad detected', !!before.pad?.connected, JSON.stringify(before.pad));
    record('ember-drift · A starts', started.started === true, `${before.s.started} -> ${started.started}`);
    record('ember-drift · left stick feeds GK', held.x > 0.5, 'GK state.x=' + held.x);
  }
  p.close();
}

fs.writeFileSync(path.join(EVIDENCE, 'pad-report.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
console.log(`\n${results.filter((r) => r.pass).length}/${results.length} checks passed · ${EVIDENCE}`);
chrome.kill('SIGKILL'); server.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
