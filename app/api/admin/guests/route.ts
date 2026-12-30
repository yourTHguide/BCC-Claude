import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/admin-auth'
import { getServiceSupabase } from '@/lib/supabase'
import { bangkokToday } from '@/lib/nightJoin'
import { guestsBoard } from '@/lib/guestsBoard'

export const dynamic = 'force-dynamic'

// Owner: every booking of a night with its next step (lib/guestsBoard.ts).
// Matching, sending and ignoring use /api/admin/night-joins.
export async function GET(req: NextRequest) {
  const auth = await requireRole(['owner', 'admin'])
  if ('response' in auth) return auth.response
  const date = req.nextUrl.searchParams.get('date') ?? bangkokToday()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'Bad date' }, { status: 400 })
  try {
    return NextResponse.json(await guestsBoard(getServiceSupabase(), date), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error('guests page: load failed', e)
    return NextResponse.json({ error: 'Couldn’t load the guests. Try again.' }, { status: 500 })
  }
}
