import assert from 'node:assert/strict'
import fs from 'node:fs'
import { documentTitle } from './document-title'

function lin(channel: number) {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function contrast(fg: string, bg: string) {
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16)
    const r = lin((n >> 16) & 255)
    const g = lin((n >> 8) & 255)
    const b = lin(n & 255)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const L1 = lum(fg)
  const L2 = lum(bg)
  const hi = Math.max(L1, L2)
  const lo = Math.min(L1, L2)
  return (hi + 0.05) / (lo + 0.05)
}

{
  assert.equal(documentTitle('/'), 'Tonight · Putts & Pints')
  assert.equal(documentTitle('/standings'), 'Standings · Putts & Pints')
  assert.equal(documentTitle('/special-events'), 'Special Events · Putts & Pints')
  assert.equal(documentTitle('/login'), 'Sign in · Putts & Pints')
  assert.equal(documentTitle('/tv'), 'Projector · Putts & Pints')
  assert.equal(documentTitle('/nope'), 'Scoreboard · Putts & Pints')
}

{
  const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
  assert.match(html, /name="viewport"/)
  assert.doesNotMatch(html, /user-scalable\s*=\s*no/i)
  assert.doesNotMatch(html, /maximum-scale\s*=\s*1(?:\.0)?/i)
  assert.match(html, /name="description"/)
  assert.match(html, /class="skip-link"/)
  assert.match(html, /href="#main"/)
}

{
  const tokens = fs.readFileSync(new URL('../styles/tokens.css', import.meta.url), 'utf8')
  const value = (name: string) => {
    const match = tokens.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))
    assert.ok(match, `${name} token`)
    return match[1]
  }
  const text3 = value('--text-3')
  const danger = value('--danger')
  // Small muted text sits on every surface, including the selected segment
  // (surface-3) and the mobile tab bar (surface-1).
  for (const bg of ['#0b1220', '#0f192b', '#142036', '#1b2943']) {
    const ratio = contrast(text3, bg)
    assert.ok(ratio >= 4.5, `${text3} on ${bg} is ${ratio.toFixed(2)}, needs 4.5:1`)
  }
  // Danger text is the unpaid / delete label on surface-2 buttons.
  assert.ok(contrast(danger, '#142036') >= 4.5, 'danger on surface-2')
  assert.ok(contrast(danger, '#0f192b') >= 4.5, 'danger on surface-1')
}

{
  const css = fs.readFileSync(new URL('../styles/base.css', import.meta.url), 'utf8')
  assert.match(css, /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)/)
}

{
  const ui = fs.readFileSync(new URL('../components/ui.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(ui, /role="tab"/)
  assert.doesNotMatch(ui, /role="tablist"/)
  assert.match(ui, /aria-pressed/)
  assert.match(ui, /aria-modal="true"/)
  assert.match(ui, /aria-labelledby/)
}

{
  const vite = fs.readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8')
  assert.match(vite, /navigateFallback:\s*'index\.html'/)
  assert.match(vite, /woff2/)
}

{
  const robots = fs.readFileSync(new URL('../../public/robots.txt', import.meta.url), 'utf8')
  assert.match(robots, /Allow:\s*\//)
}

console.log('Accessibility guard tests passed ✔')
