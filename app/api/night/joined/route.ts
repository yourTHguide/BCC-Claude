import { NextRequest, NextResponse } from 'next/server'
import { getServiceSupabase } from '@/lib/supabase'
import { DEVICE_COOKIE, deviceHash } from '@/lib/nightJoin'

export const dynamic = 'force-dynamic'

// This phone tapped "Join the WhatsApp group" (sent in the background).
export async function POST(req: NextRequest) {
  const device = deviceHash(req.cookies?.get(DEVICE_COOKIE)?.value)
  const { date } = await req.json().catch(() => ({}))
  if (device && /^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
    const { error } = await getServiceSupabase().from('night_joins').update({ joined_at: new Date().toISOString() })
      .eq('device_hash', device).eq('event_date', date).eq('status', 'matched').is('joined_at', null)
    if (error) console.error('night joined: not saved', error)
  }
  return NextResponse.json({ ok: true })
}
