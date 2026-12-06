// Shatterworld WebXR proof: emulated session, third (default) and first person eye offsets, stick metres,
// 30 deg snap, view toggle, zero console errors. Flat regression at 390x844 and 1280x720.
import { chromium } from '/home/cluer/tools/node_modules/playwright-core/index.mjs';
import { mkdirSync, existsSync } from 'node:fs';

const CHROME = ['/home/cluer/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', '/home/cluer/tools/pw/chromium-1255/chrome-linux64/chrome'].find(existsSync);
const BASE = 'http://127.0.0.1:8144/dist-vr.html';
const OUT = new URL('../shots/vr/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = { vr: {}, flat: {} };
const assert = (n, ok, d) => { report.vr[n] = { pass: !!ok, detail: d }; console.log((ok ? 'PASS ' : 'FAIL ') + n + '  ' + JSON.stringify(d)); };

async function open(page) {
  await page.goto(BASE + '?xrtest=1&cb=' + Date.now());
  await page.waitForFunction(() => window.__XRV && window.__dbg, null, { timeout: 180000 });
  await sleep(2500);
}

{
  const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--disable-background-timer-throttling'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push('console: ' + m.text()); });
  await open(page);

  const sup = await page.evaluate(() => ({ supported: window.__game.vr.state.supported, cta: !document.getElementById('ctaVR').classList.contains('hidden') }));
  assert('session-supported-and-button', sup.supported && sup.cta, sup);

  const s0 = await page.evaluate(() => window.__XRV.start('third'));
  await page.evaluate(() => { document.getElementById('cta').click(); window.__game.pause(true); window.__XRV.step(2); });
  const third = await page.evaluate(() => {
    const s = window.__XRV.step(2);
    const dx = s.player[0] - s.eye[0], dy = (s.player[1] + 1.2) - s.eye[1], dz = s.player[2] - s.eye[2];
    const l = Math.hypot(dx, dy, dz) || 1; const t = [dx / l, dy / l, dz / l];
    s.dot = +(s.fwd[0] * t[0] + s.fwd[1] * t[1] + s.fwd[2] * t[2]).toFixed(4);
    s.phase = window.__dbg().state;
    return s;
  });
  assert('session-started-third-default', s0.mode === 'third' && third.presenting, { mode: s0.mode, presenting: third.presenting, phase: third.phase });
  assert('third-person-3m-behind-1.2m-above', Math.abs(third.horizontal - 3) <= 0.03 && Math.abs(third.above - 1.2) <= 0.03, { horizontal: third.horizontal, above: third.above });
  assert('third-person-looks-at-player', third.dot > 0.999, { dot: third.dot });
  await page.screenshot({ path: OUT + 'shatterworld-vr-third.png' });

  const first = await page.evaluate(() => { window.__XRV.toggleView('first'); return window.__XRV.step(2); });
  assert('first-person-eye-1.6m-above-player', first.mode === 'first' && first.horizontal <= 0.03 && Math.abs(first.above - 1.6) <= 0.03, { horizontal: first.horizontal, above: first.above });
  await page.screenshot({ path: OUT + 'shatterworld-vr-first.png' });

  const move = await page.evaluate(() => {
    const p0 = { x: window.__game.P.x, z: window.__game.P.z }, yaw = window.__game.CAM.yaw;
    window.__XRV.setStick('left', 0, -1);
    window.__XRV.step(45, 1 / 30);
    window.__XRV.setStick('left', 0, 0);
    const dx = window.__game.P.x - p0.x, dz = window.__game.P.z - p0.z, dist = Math.hypot(dx, dz);
    return { dist: +dist.toFixed(3), along: dist ? +((dx * Math.sin(yaw) + dz * Math.cos(yaw)) / dist).toFixed(3) : 0, yawDeg: +(yaw * 180 / Math.PI).toFixed(1), vignette: window.__XRV.state().vignette };
  });
  assert('left-stick-moves-player-metres', move.dist > 0.4 && move.along > 0.9, move);
  assert('vignette-while-moving', move.vignette > 0.2, { vignette: move.vignette });

  const snap = await page.evaluate(() => {
    const yaw = () => window.__game.CAM.yaw;
    window.__XRV.setStick('right', 0, 0); window.__XRV.step(1);
    const y0 = yaw();
    window.__XRV.setStick('right', 1, 0); window.__XRV.step(1);
    const y1 = yaw();
    window.__XRV.setStick('right', 0, 0); window.__XRV.step(1);
    window.__XRV.setStick('right', 1, 0); window.__XRV.step(1);
    const y2 = yaw();
    window.__XRV.setStick('right', 0, 0); window.__XRV.step(1);
    return { d1: +((y1 - y0) * 180 / Math.PI).toFixed(3), d2: +((y2 - y1) * 180 / Math.PI).toFixed(3) };
  });
  assert('snap-turn-30-degrees', Math.abs(Math.abs(snap.d1) - 30) < 0.01 && Math.abs(Math.abs(snap.d2) - 30) < 0.01, snap);

  const tog = await page.evaluate(() => {
    const b = window.__XRV.state().mode;
    window.__XRV.press('left', 4, true); window.__XRV.step(1);
    window.__XRV.press('left', 4, false); window.__XRV.step(1);
    return { before: b, after: window.__XRV.state().mode };
  });
  assert('A-or-X-toggles-view', tog.before !== tog.after, tog);

  const modes = await page.evaluate(() => {
    window.__XRV.setOpts({ seated: 1 }); window.__XRV.toggleView('first');
    const seated = window.__XRV.step(2); window.__XRV.setOpts({ seated: 0 });
    window.__XRV.toggleView('table'); const table = window.__XRV.step(2);
    window.__XRV.toggleView('third'); window.__XRV.step(1);
    return { seatedAbove: seated.above, tableScale: table.rigScale, finite: table.eye.every(Number.isFinite) && table.player.every(Number.isFinite) };
  });
  assert('seated-eye-1.2m', Math.abs(modes.seatedAbove - 1.2) <= 0.03, { above: modes.seatedAbove });
  assert('table-diorama-still-works', Math.abs(modes.tableScale - 1) > 0.5 && modes.finite, { rigScale: modes.tableScale, finite: modes.finite });

  const exit = await page.evaluate(() => { window.__XRV.exit(); return { presenting: window.__XRV.state().presenting, scale: window.__game.rig.scale.x, state: window.__dbg().state }; });
  assert('exit-restores-flat', !exit.presenting && Math.abs(exit.scale - 1) < 1e-6, exit);

  assert('zero-console-errors', errors.length === 0, { count: errors.length, first: errors[0] || null });
  await browser.close();
}

for (const [w, h, tag] of [[390, 844, 'phone-390x844'], [1280, 720, 'desktop-1280x720']]) {
  const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push('console: ' + m.text()); });
  await page.goto(BASE + '?cb=' + Date.now());
  await page.waitForFunction(() => window.__dbg && window.__XRV && window.__dbg().state, null, { timeout: 180000 });
  await sleep(2000);
  const menu = await page.evaluate(() => ({ state: window.__dbg().state, cta: !!document.getElementById('cta'), vr: !document.getElementById('ctaVR').classList.contains('hidden') }));
  await page.evaluate(() => document.getElementById('cta').click());
  const play = await page.evaluate(() => {
    const P = window.__game.P, p0 = { x: P.x, z: P.z };
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', bubbles: true }));
    window.__game.advance(1.2, true);
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'w', code: 'KeyW', bubbles: true }));
    return { state: window.__dbg().state, dist: +Math.hypot(P.x - p0.x, P.z - p0.z).toFixed(3) };
  });
  report.flat[tag] = { menu, play, errors: errors.slice(0, 5) };
  console.log((menu.state === 'menu' && menu.vr === false && play.state === 'play' && play.dist > 0.2 && errors.length === 0 ? 'PASS ' : 'FAIL ') + tag + '  ' + JSON.stringify(report.flat[tag]));
  await browser.close();
}
console.log('\nREPORT ' + JSON.stringify(report, null, 1));
