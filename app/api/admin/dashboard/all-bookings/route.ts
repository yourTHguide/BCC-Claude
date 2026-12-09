import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/admin-auth'
import { loadBookingsPage, parseFilters } from '@/lib/operator/bookings'

export const dynamic = 'force-dynamic'

// /dashboard Bookings tab (owner, 9 Dec 2026): every Club Crawl booking —
// website and imported (Bókun / OTA) — from the same loader as /operator
// Bookings. Query: period, from, to, source, status, q (name / code / date).
export async function GET(req: NextRequest) {
  const auth = await requireRole(['owner', 'admin'])
  if ('response' in auth) return auth.response
  const sp = Object.fromEntries(new URL(req.url).searchParams.entries())
  try {
    const d = await loadBookingsPage({ ...parseFilters(sp), clubCrawlOnly: true })
    return NextResponse.json({ range: d.range, groups: d.groups, total: d.total, sources: d.sources, error: d.error })
  } catch (err) {
    console.error('all-bookings error', err)
    return NextResponse.json({ error: 'Could not load bookings.' }, { status: 500 })
  }
}
