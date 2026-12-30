// /night: every guest finds their country code (30 Dec 2026: Bulgaria and
// Greece were missing), and ready-made WhatsApp messages carry no emojis.
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { DIALS, dialOf } = await import('../lib/dialCodes.ts')
const { cleanPhone, waLink, waMessage } = await import('../lib/nightJoin.ts')
const { remindMessage } = await import('../lib/guestsBoard.ts')

test('all countries are listed once, with the right codes', () => {
  assert.ok(DIALS.length > 220); assert.equal(new Set(DIALS.map((d) => d.iso)).size, DIALS.length)
  assert.ok(DIALS.every((d) => /^\+\d{1,4}$/.test(d.code) && d.name.length > 2), 'names and codes look right')
  const want = { BG: '+359', GR: '+30', RO: '+40', HU: '+36', HR: '+385', RS: '+381', TR: '+90', UA: '+380', SA: '+966', QA: '+974', KW: '+965', EG: '+20', NG: '+234', KE: '+254', BD: '+880', PK: '+92', LK: '+94', NP: '+977', CO: '+57', CL: '+56', PE: '+51', CY: '+357', MT: '+356', SK: '+421', SI: '+386', EE: '+372', LV: '+371', LT: '+370', IS: '+354', LU: '+352', KH: '+855', LA: '+856', MM: '+95', US: '+1', CA: '+1', GB: '+44', TH: '+66', IN: '+91', HK: '+852', MO: '+853' }
  for (const [iso, code] of Object.entries(want)) assert.equal(dialOf(iso), code, iso)
  assert.equal(DIALS.find((d) => d.iso === 'BG')!.flag, '🇧🇬')
})
test('numbers: picked country, or typed in full with +', () => {
  assert.equal(cleanPhone('+359', '088 123 4567'), '+359881234567')
  assert.equal(cleanPhone('+30', '697 123 4567'), '+306971234567')
  assert.equal(cleanPhone('+44', '+359 88 123 4567'), '+359881234567')
})
test('no emojis in WhatsApp links; accents and other alphabets stay', () => {
  const t = (u: string) => decodeURIComponent(u.split('text=')[1])
  for (const m of [remindMessage('Érica 李', 'NYE', '2026-12-31', '2026-12-30'), waMessage('Ann', 'https://chat.whatsapp.com/x', '2026-12-31', 'NYE', new Date('2026-12-30T05:00:00Z')), waMessage('Ann', 'L', '2026-12-30', null, new Date('2026-12-30T05:00:00Z'))]) {
    const x = t(waLink('+30 697', m)); assert.ok(!/[\u{2600}-\u{27BF}\u{1F000}-\u{1FAFF}\uFE0F]/u.test(x), x); assert.ok(!/  /.test(x), x)
  }
  assert.match(t(waLink('1', remindMessage('Érica', 'NYE', '2026-12-31', '2026-12-30'))), /^Hi Érica! This is Bangkok Club Crawl/)
  assert.match(t(waLink('1', waMessage('Ann', 'L', '2026-12-31', 'NYE', new Date('2026-12-30T05:00:00Z')))), /\n\nIt’s tomorrow/)
})
