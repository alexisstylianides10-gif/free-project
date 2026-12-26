// Rebuilds the logo files. Needs Playwright available: node scripts/icons.mjs
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const mark = `<g fill="none" stroke-linecap="round"><path d="M22 15v34" stroke="#fff" stroke-width="5"/><path d="M43 17c0 9-8 15-21 15 13 0 21 6 21 15" stroke="#fff" stroke-width="5"/></g><circle cx="43" cy="17" r="6.2" fill="#7FA2E6"/><circle cx="43" cy="47" r="6.2" fill="#fff"/>`
const svg = (radius, scale = 1) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="${radius}" fill="#17243A"/><g transform="translate(${32 - 32 * scale} ${32 - 32 * scale}) scale(${scale})">${mark}</g></svg>`
writeFileSync('public/favicon.svg', svg(15))
const browser = await chromium.launch()
for (const [name, size, radius, scale] of [['icon-192', 192, 15, 1], ['icon-512', 512, 15, 1], ['maskable-512', 512, 0, 0.76], ['apple-touch-icon', 180, 0, 0.9]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px}</style>${svg(radius, scale)}`)
  await page.screenshot({ path: `public/icons/${name}.png`, omitBackground: true })
}
await browser.close()
