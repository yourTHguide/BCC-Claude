import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/admin-auth'
import { getServiceSupabase } from '@/lib/supabase'
import { hostAcademy, markDone } from '@/lib/academy'
import { ACADEMY_FOR_HOSTS } from '@/lib/features'

export const dynamic = 'force-dynamic'

// The Host Academy for whoever is signed in (hosts and the owner).
// GET (?preview=1 for owner/admin: include drafts) · POST { lessonId, done }
export async function GET(req: NextRequest) {
  const auth = await requireAdmin()
  if ('response' in auth) return auth.response
  const preview = req.nextUrl.searchParams.get('preview') === '1' && auth.admin.role !== 'staff'
  // Hidden from hosts until the owner switches it on.
  if (!ACADEMY_FOR_HOSTS && auth.admin.role === 'staff') return NextResponse.json({ training: { done: 0, total: 0, next: null }, sections: [] })
  return NextResponse.json(await hostAcademy(getServiceSupabase(), auth.admin.userId, { drafts: preview }))
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin()
  if ('response' in auth) return auth.response
  const body = await req.json().catch(() => ({}))
  const r = await markDone(getServiceSupabase(), auth.admin.userId, String(body.lessonId ?? ''), body.done !== false)
  return NextResponse.json(r.status === 200 ? { ok: true } : { error: r.error }, { status: r.status })
}
