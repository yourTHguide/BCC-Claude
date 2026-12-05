import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/admin-auth'
import { getServiceSupabase } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

// Owner: change how many guests a website booking covers (e.g. a guest
// brings a friend and pays on the night). The amount paid is not changed;
// the change is noted on the booking. Body: { bookingId, quantity, reason? }
export async function POST(req: NextRequest) {
  const auth = await requireRole(['owner', 'admin'])
  if ('response' in auth) return auth.response
  const body = await req.json().catch(() => ({}))
  const quantity = Number(body.quantity)
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 30) return NextResponse.json({ error: 'Enter a number of guests from 1 to 30.' }, { status: 400 })
  const db = getServiceSupabase()
  const { data: b } = await db.from('bookings').select('id, quantity, notes, status').eq('id', String(body.bookingId ?? '')).maybeSingle()
  const row = b as any
  if (!row) return NextResponse.json({ error: 'Booking not found.' }, { status: 404 })
  if (row.status !== 'confirmed') return NextResponse.json({ error: 'Only active bookings can be changed.' }, { status: 409 })
  if (row.quantity === quantity) return NextResponse.json({ ok: true })
  const stamp = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short' }).format(new Date())
  const reason = String(body.reason ?? '').trim().slice(0, 200)
  const line = `${stamp}: Guests changed ${row.quantity} → ${quantity} by ${auth.admin.displayName ?? 'owner'}${reason ? ` — ${reason}` : ''}`
  const { error } = await db.from('bookings').update({ quantity, notes: row.notes ? `${row.notes} | ${line}` : line }).eq('id', row.id)
  if (error) return NextResponse.json({ error: 'Could not save.' }, { status: 500 })
  return NextResponse.json({ ok: true, from: row.quantity, to: quantity })
}
