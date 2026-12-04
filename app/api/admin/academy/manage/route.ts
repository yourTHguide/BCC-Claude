import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/admin-auth'
import { getServiceSupabase } from '@/lib/supabase'
import { deleteLesson, moveLesson, ownerAcademy, saveLesson } from '@/lib/academy'

export const dynamic = 'force-dynamic'

// Owner: write, order and publish Academy lessons; see training progress.
// GET → sections, lessons (drafts too), progress
// POST { action: 'save', lesson } | { action: 'delete', id } | { action: 'move', id, dir }
export async function GET() {
  const auth = await requireRole(['owner', 'admin'])
  if ('response' in auth) return auth.response
  return NextResponse.json(await ownerAcademy(getServiceSupabase()))
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(['owner', 'admin'])
  if ('response' in auth) return auth.response
  const db = getServiceSupabase()
  const body = await req.json().catch(() => ({}))
  const r: any = body.action === 'save' ? await saveLesson(db, body.lesson ?? {})
    : body.action === 'delete' ? await deleteLesson(db, String(body.id ?? ''))
    : body.action === 'move' ? await moveLesson(db, String(body.id ?? ''), body.dir === 'up' ? 'up' : 'down')
    : { status: 400, error: 'Unknown action' }
  return NextResponse.json(r.status === 200 ? { ok: true, id: r.id } : { error: r.error }, { status: r.status })
}
