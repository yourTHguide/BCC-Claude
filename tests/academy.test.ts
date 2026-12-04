// Host Academy: owner writes / orders / publishes; hosts see only published
// lessons and tick required ones; owner sees training progress.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { FakeDb } from './helpers/fakeDb.ts'

process.env.NEXT_PUBLIC_ACADEMY = 'on'
const host = await import('../app/api/admin/academy/route.ts')
const manage = await import('../app/api/admin/academy/manage/route.ts')
const { videoEmbed } = await import('../lib/academy.ts')

const OWNER = { userId: 'owner', role: 'owner', email: 'o@example.test', displayName: 'Guide' }
const ICE = { userId: 'ice', role: 'staff', email: 'i@example.test', displayName: 'Ice' }
let db: FakeDb
beforeEach(() => {
  db = new FakeDb()
  Object.assign(globalThis as any, { __db: db, __admin: OWNER })
  db.insertRow('admin_users', { user_id: 'ice', role: 'staff', display_name: 'Ice' })
  db.insertRow('admin_users', { user_id: 'owner', role: 'owner', display_name: 'Guide' })
  db.insertRow('academy_sections', { id: 's1', track: 'bcc', kind: 'lessons', title: 'Start here', emoji: '👋', sort: 1 })
  db.insertRow('academy_sections', { id: 's2', track: 'bcc', kind: 'situations', title: 'Situations', emoji: '🆘', sort: 2 })
})
const post = (h: any, body: object) => h.POST(new NextRequest('http://x', { method: 'POST', body: JSON.stringify(body) }))
const get = async (h: any, url = 'http://x') => (await h.GET(new NextRequest(url))).json()

test('video links become players', () => {
  assert.equal(videoEmbed('https://youtu.be/abcDEF123'), 'https://www.youtube-nocookie.com/embed/abcDEF123')
  assert.equal(videoEmbed('https://www.youtube.com/watch?v=abcDEF123&t=4'), 'https://www.youtube-nocookie.com/embed/abcDEF123')
  assert.equal(videoEmbed('https://vimeo.com/123456'), 'https://player.vimeo.com/video/123456')
  assert.equal(videoEmbed('https://drive.google.com/file/d/AbC_1/view?usp=sharing'), 'https://drive.google.com/file/d/AbC_1/preview')
  assert.equal(videoEmbed('https://example.com/v.mp4'), null)
})

test('drafts stay hidden from hosts; published required lessons count toward training', async () => {
  const a = await (await post(manage, { action: 'save', lesson: { sectionId: 's1', title: 'Welcome', steps: 'One\nTwo', required: true, published: false } })).json()
  const b = await (await post(manage, { action: 'save', lesson: { sectionId: 's1', title: 'Standard', required: true, published: true, videoUrl: 'https://youtu.be/xyz123456' } })).json()
  assert.ok(a.id && b.id)
  ;(globalThis as any).__admin = ICE
  let v = await get(host)
  assert.deepEqual(v.sections.map((s: any) => s.lessons.map((l: any) => l.title)), [['Standard']])
  assert.deepEqual(v.training, { done: 0, total: 1, next: { id: b.id, title: 'Standard' } })
  assert.equal(v.sections[0].lessons[0].embed, 'https://www.youtube-nocookie.com/embed/xyz123456')
  // A host can't tick a draft, can tick a published lesson.
  assert.equal((await post(host, { lessonId: a.id })).status, 404)
  assert.equal((await post(host, { lessonId: b.id })).status, 200)
  v = await get(host)
  assert.deepEqual([v.training.done, v.training.next], [1, null])
  // Hosts can't use the editor; preview=1 is ignored for them.
  assert.equal((await post(manage, { action: 'save', lesson: { sectionId: 's1', title: 'x' } })).status, 403)
  assert.equal((await get(host, 'http://x?preview=1')).sections[0].lessons.length, 1)
  // Owner sees progress.
  ;(globalThis as any).__admin = OWNER
  const m = await get(manage)
  assert.deepEqual(m.progress.hosts, [{ name: 'Ice', done: [b.id] }])
  assert.equal((await get(host, 'http://x?preview=1')).sections[0].lessons.length, 2, 'owner preview shows drafts')
})

test('reorder, edit and delete', async () => {
  const ids: string[] = []
  for (const t of ['A', 'B', 'C']) ids.push((await (await post(manage, { action: 'save', lesson: { sectionId: 's1', title: t, published: true } })).json()).id)
  await post(manage, { action: 'move', id: ids[2], dir: 'up' })
  let m = await get(manage)
  assert.deepEqual(m.sections[0].lessons.map((l: any) => l.title), ['A', 'C', 'B'])
  await post(manage, { action: 'save', lesson: { id: ids[0], sectionId: 's2', title: 'A moved', published: true } })
  await post(manage, { action: 'delete', id: ids[1] })
  m = await get(manage)
  assert.deepEqual([m.sections[0].lessons.map((l: any) => l.title), m.sections[1].lessons.map((l: any) => l.title)], [['C'], ['A moved']])
  assert.equal((await post(manage, { action: 'save', lesson: { sectionId: 's1', title: 'Bad', videoUrl: 'http://x' } })).status, 400)
})
