// Before/after proof still for a launcher game: one viewport, median frame time, draw calls.
// node tests/upgrade_shot.mjs <url> <name> <w> <h> <outDir>
import path from 'node:path'
import fs from 'node:fs'
const [url, name, w, h, outDir] = process.argv.slice(2)
const pw = (await import('/home/cluer/tools/node_modules/playwright-core/index.js')).default; const { chromium } = pw
const browser = await chromium.launch({ executablePath: '/home/cluer/tools/pw/chromium-1255/chrome-linux64/chrome',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], headless: true })
const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, isMobile: +w < 600, hasTouch: +w < 600 })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(e.message.slice(0, 240)))
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 240)) })
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 })
await page.waitForFunction(() => window.__game && (window.__game.state?.().started || window.__game.state?.().mode === 'play'), null, { timeout: 30000 }).catch(() => {})
if (!(await page.evaluate(() => window.__game?.state?.().started || window.__game?.state?.().mode === 'play'))) {
  await page.evaluate(() => { const b = [...document.querySelectorAll('button,a')].find((e) => /^\s*(play|start|begin|enter)\b/i.test(e.innerText || '')); if (b) b.click() })
  await page.waitForFunction(() => window.__game?.state?.().started || window.__game?.state?.().mode === 'play', null, { timeout: 30000 }).catch(() => {})
}
await page.waitForTimeout(1200)
const stats = await page.evaluate(async () => {
  const d = []
  let last = performance.now()
  await new Promise((res) => { let n = 0; const f = (t) => { d.push(t - last); last = t; if (++n < 90) requestAnimationFrame(f); else res() }; requestAnimationFrame(f) })
  d.sort((a, b) => a - b)
  const r = window.__game?.renderer || window.game?.renderer
  return { medianMs: +d[Math.floor(d.length / 2)].toFixed(2), p95Ms: +d[Math.floor(d.length * 0.95)].toFixed(2), calls: r?.info?.render?.calls ?? null, triangles: r?.info?.render?.triangles ?? null, state: window.__game?.state?.() || null, dbg: window.__dbg?.() || null }
})
fs.mkdirSync(outDir, { recursive: true })
const file = path.join(outDir, `${name}-${w}x${h}.png`)
await page.screenshot({ path: file })
console.log(JSON.stringify({ file, bytes: fs.statSync(file).size, stats, errors: errs.slice(0, 5) }))
await browser.close()
