import { NextRequest, NextResponse } from 'next/server'
import { getServiceSupabase } from '@/lib/supabase'
import { declineUpgrade, guestView, payUpgrade } from '@/lib/upgrades'

export const dynamic = 'force-dynamic'
export const maxDuration = 60
export const preferredRegion = 'sin1' // next to the database (Singapore): many small lookups

// The guest's "pay the difference and move" page. The token is the only key.
//   GET → what to show.  POST { action: 'pay' | 'decline' }
async function run(fn: () => Promise<{ status: number; [k: string]: any }>) {
  try {
    const { status, ...rest } = await fn()
    return NextResponse.json(rest, { status })
  } catch (err) {
    console.error('upgrade page error', err)
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}
export async function GET(_req: NextRequest, { params }: { params: { token: string } }) {
  return run(() => guestView(getServiceSupabase(), params.token))
}
export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const body = await req.json().catch(() => ({}))
  if (body.action === 'pay') return run(() => payUpgrade(getServiceSupabase(), params.token))
  if (body.action === 'decline') return run(() => declineUpgrade(getServiceSupabase(), params.token))
  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}
