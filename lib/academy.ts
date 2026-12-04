import type { SupabaseClient } from '@supabase/supabase-js'

// Host Academy (Dec 2026): training and on-the-night help in the host app.
// Sections belong to a programme ("track"), so the same Academy can later
// hold BEST Nightlife Thailand training beyond the bar crawl. Hosts see only
// published lessons; the owner writes, orders and publishes them.

export const TRACK = 'bcc'
export type SectionKind = 'lessons' | 'situations' | 'icebreakers' | 'venues'

// A video link becomes an embeddable player URL (YouTube, Vimeo, Google
// Drive); anything else stays a plain link.
export function videoEmbed(url: string | null | undefined): string | null {
  const u = String(url ?? '').trim()
  if (!u) return null
  let m = u.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/)
  if (m) return `https://www.youtube-nocookie.com/embed/${m[1]}`
  m = u.match(/vimeo\.com\/(?:video\/)?(\d+)/)
  if (m) return `https://player.vimeo.com/video/${m[1]}`
  m = u.match(/drive\.google\.com\/file\/d\/([\w-]+)/)
  if (m) return `https://drive.google.com/file/d/${m[1]}/preview`
  return null
}

const lines = (s: string | null | undefined) => String(s ?? '').split('\n').map((x) => x.trim()).filter(Boolean)

async function load(db: SupabaseClient, track = TRACK) {
  const { data: sections } = await db.from('academy_sections').select('*').eq('track', track)
  const secs = ((sections ?? []) as any[]).sort((a, b) => a.sort - b.sort)
  const { data: lessons } = secs.length ? await db.from('academy_lessons').select('*').in('section_id', secs.map((s) => s.id)) : { data: [] }
  return { secs, lessons: ((lessons ?? []) as any[]).sort((a, b) => a.sort - b.sort) }
}

// The host's Academy: published lessons, what they've finished, training progress.
export async function hostAcademy(db: SupabaseClient, userId: string, opts: { drafts?: boolean } = {}) {
  const { secs, lessons } = await load(db)
  const visible = lessons.filter((l) => l.published || opts.drafts)
  const { data: prog } = await db.from('academy_progress').select('lesson_id').eq('user_id', userId)
  const done = new Set(((prog ?? []) as any[]).map((p) => p.lesson_id))
  const required = visible.filter((l) => l.required)
  return {
    training: { done: required.filter((l) => done.has(l.id)).length, total: required.length, next: required.find((l) => !done.has(l.id)) ? { id: required.find((l) => !done.has(l.id)).id, title: required.find((l) => !done.has(l.id)).title } : null },
    sections: secs.map((s) => {
      const ls = visible.filter((l) => l.section_id === s.id)
      return {
        id: s.id, kind: s.kind, title: s.title, emoji: s.emoji, blurb: s.blurb,
        lessons: ls.map((l) => ({
          id: l.id, title: l.title, required: l.required, done: done.has(l.id), published: l.published, tag: l.tag,
          steps: lines(l.steps), notes: l.notes, videoUrl: l.video_url, embed: videoEmbed(l.video_url),
        })),
      }
    }).filter((s) => s.lessons.length || opts.drafts),
  }
}

export async function markDone(db: SupabaseClient, userId: string, lessonId: string, done: boolean) {
  const { data: l } = await db.from('academy_lessons').select('id, published').eq('id', lessonId).maybeSingle()
  if (!l || !(l as any).published) return { status: 404, error: 'Lesson not found.' }
  if (done) {
    const { error } = await db.from('academy_progress').upsert({ user_id: userId, lesson_id: lessonId, done_at: new Date().toISOString() }, { onConflict: 'user_id,lesson_id' })
    if (error) return { status: 500, error: 'Could not save.' }
  } else {
    await db.from('academy_progress').delete().eq('user_id', userId).eq('lesson_id', lessonId)
  }
  return { status: 200 }
}

// ── Owner ───────────────────────────────────────────────────────────────────
export async function ownerAcademy(db: SupabaseClient) {
  const { secs, lessons } = await load(db)
  const { data: hosts } = await db.from('admin_users').select('user_id, display_name, role')
  const { data: prog } = await db.from('academy_progress').select('user_id, lesson_id')
  const required = lessons.filter((l) => l.published && l.required)
  const doneBy = new Map<string, Set<string>>()
  for (const p of (prog ?? []) as any[]) doneBy.set(p.user_id, new Set([...Array.from(doneBy.get(p.user_id) ?? []), p.lesson_id]))
  return {
    sections: secs.map((s) => ({ id: s.id, kind: s.kind, title: s.title, emoji: s.emoji, blurb: s.blurb, lessons: lessons.filter((l) => l.section_id === s.id) })),
    progress: {
      lessons: required.map((l) => ({ id: l.id, title: l.title })),
      hosts: ((hosts ?? []) as any[]).filter((h) => h.role === 'staff').map((h) => ({ name: h.display_name ?? 'Host', done: required.filter((l) => doneBy.get(h.user_id)?.has(l.id)).map((l) => l.id) })),
    },
  }
}

const clip = (v: unknown, n: number) => { const s = String(v ?? '').trim(); return s ? s.slice(0, n) : null }

export async function saveLesson(db: SupabaseClient, input: any) {
  const title = clip(input.title, 120)
  if (!title) return { status: 400, error: 'Give the lesson a title.' }
  const { data: sec } = await db.from('academy_sections').select('id').eq('id', String(input.sectionId ?? '')).maybeSingle()
  if (!sec) return { status: 400, error: 'Choose a section.' }
  const video = clip(input.videoUrl, 500)
  if (video && !/^https:\/\//.test(video)) return { status: 400, error: 'The video link must start with https://' }
  const row = {
    section_id: (sec as any).id, title, video_url: video, steps: clip(input.steps, 5000), notes: clip(input.notes, 5000), tag: clip(input.tag, 60),
    required: !!input.required, published: !!input.published, updated_at: new Date().toISOString(),
  }
  if (input.id) {
    const { error } = await db.from('academy_lessons').update(row).eq('id', String(input.id))
    return error ? { status: 500, error: 'Could not save.' } : { status: 200, id: String(input.id) }
  }
  const { data: last } = await db.from('academy_lessons').select('sort').eq('section_id', row.section_id)
  const sort = Math.max(0, ...((last ?? []) as any[]).map((l) => l.sort)) + 1
  const { data, error } = await db.from('academy_lessons').insert({ ...row, sort }).select('id').single()
  return error ? { status: 500, error: 'Could not save.' } : { status: 200, id: (data as any).id }
}

export async function deleteLesson(db: SupabaseClient, id: string) {
  await db.from('academy_lessons').delete().eq('id', id)
  return { status: 200 }
}

// Move a lesson up or down within its section.
export async function moveLesson(db: SupabaseClient, id: string, dir: 'up' | 'down') {
  const { data: l } = await db.from('academy_lessons').select('id, section_id, sort').eq('id', id).maybeSingle()
  if (!l) return { status: 404, error: 'Not found.' }
  const { data: sib } = await db.from('academy_lessons').select('id, sort').eq('section_id', (l as any).section_id)
  const list = ((sib ?? []) as any[]).sort((a, b) => a.sort - b.sort)
  const i = list.findIndex((x) => x.id === id)
  const j = dir === 'up' ? i - 1 : i + 1
  if (j < 0 || j >= list.length) return { status: 200 }
  ;[list[i], list[j]] = [list[j], list[i]]
  for (let k = 0; k < list.length; k++) await db.from('academy_lessons').update({ sort: k + 1 }).eq('id', list[k].id)
  return { status: 200 }
}
