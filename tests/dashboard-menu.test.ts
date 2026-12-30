// Every dashboard page shows the same tabs (30 Dec 2026: the main dashboard
// had its own list and missed WhatsApp list, Requests and Academy).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('the main dashboard uses the shared menu list, on phone and computer', () => {
  const page = readFileSync(new URL('../app/dashboard/page.tsx', import.meta.url), 'utf8')
  assert.equal(page.match(/PAGE_LINKS\.map/g)?.length, 2)
  assert.ok(!/href="\/dashboard\/(products|team|leads|reports)"/.test(page), 'no second hand-written list')
  const menu = readFileSync(new URL('../components/dashboard/DashboardMenu.tsx', import.meta.url), 'utf8')
  assert.match(menu, /'\/dashboard\/whatsapp'/)
})
