import { createHash, randomBytes } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { classifyEmail } from '@/lib/bokun/contact'
import { bokunConfigured } from '@/lib/bokun/client'
import { fetchBokunBookings } from '@/lib/bokun/sync'
import { ACTIVE_STATUSES } from '@/lib/bokun/normalize'
import { BCC_PRODUCT_SLUG } from '@/lib/bookingAvailability'
import { ensureGuest } from '@/lib/guests'
import { noEmoji } from '@/lib/noEmoji'

// "Your night" page (owner, 28 Nov 2026): bkkclubcrawl.com/night.
// The guest leaves the name on their booking, email, WhatsApp number and the
// date they booked. We match it against that date's bookings — website,
// imported OTA, and Bókun read live (nothing is imported) — so the group link
// only ever goes to real guests. Unmatched entries are re-checked every 15
// minutes; still unmatched by 5 PM on the day, the owner matches or ignores.
// The page shows the Join button and meeting point only to a matched guest
// whose booking is still active, as soon as the owner has added the group link
// (owner, 30 Dec 2026: also before the day — New Year's guests check in early).

export const DEVICE_COOKIE = 'bcc_night'
export const RECHECK_MINUTES = 10
export const OWNER_CHECK_HOUR = 17

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
export const newDeviceToken = () => randomBytes(24).toString('base64url')
export const deviceHash = (token: string | null | undefined) => (token && /^[A-Za-z0-9_-]{20,64}$/.test(token) ? sha(token) : null)

export const bangkokToday = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10)
const bangkokHour = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).getUTCHours()
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10)
const isMonday = (iso: string) => new Date(iso + 'T00:00:00Z').getUTCDay() === 1

// ── Name matching ───────────────────────────────────────────────────────────
export function normName(s: string | null | undefined): string {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}
function lev(a: string, b: string): number {
  const m = a.length, n = b.length
  if (!m) return n
  if (!n) return m
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[n]
}
// 0..1 — how likely two names are the same person.
export function nameScore(input: string, candidate: string): number {
  const a = normName(input), b = normName(candidate)
  if (!a || !b) return 0
  if (a === b) return 1
  const ta = a.split(' '), tb = b.split(' ')
  if (ta.length === tb.length && [...ta].sort().join(' ') === [...tb].sort().join(' ')) return 0.98   // "Lee Ann" / "Ann Lee"
  const ratio = 1 - lev(a, b) / Math.max(a.length, b.length)
  // Every word of the shorter name is in the longer one: "Maria Garcia" / "Maria Garcia Lopez".
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta]
  if (short.length >= 2 && short.every((t) => long.includes(t))) return 0.9
  if (ta.length > 1 && tb.length > 1 && ta[0] === tb[0]) {
    const la = ta[ta.length - 1], lb = tb[tb.length - 1]
    if (la === lb) return 0.95                                    // middle name differs
    if (la[0] === lb[0]) return 0.9                               // "Ann L" / "Ann Lee"
  }
  if (ratio >= 0.8) return ratio * 0.95                           // typos: "Jon Smyth" / "John Smith"
  if (ta.length === 1 && tb.includes(ta[0]) && ta[0].length >= 3) return 0.75   // first name only
  if (tb.length === 1 && ta.includes(tb[0]) && tb[0].length >= 3) return 0.75
  // First name only, one letter off ("Jon" / "John Smith") — accepted only if
  // nobody else on that night is close.
  if (ta.length === 1 && ta[0].length >= 3 && lev(ta[0], tb[0]) === 1) return 0.7
  return 0
}

export interface Candidate { kind: 'bookings' | 'ota_bookings' | 'bokun'; id: string; name: string; email: string | null; eventId: string | null }

export function pickMatch(input: { name: string; email: string | null }, cands: Candidate[]): Candidate | null {
  if (input.email) {
    const byEmail = cands.filter((c) => c.kind === 'bookings' && c.email && c.email === input.email)
    if (byEmail.length === 1) return byEmail[0]
  }
  const scored = cands.map((c) => ({ c, s: nameScore(input.name, c.name) })).filter((x) => x.s > 0).sort((x, y) => y.s - x.s)
  if (!scored.length) return null
  const best = scored[0]
  if (best.s < 0.7) return null
  // Ambiguous if another, differently-named booking scores about as well.
  // (The same person in our copy and in Bókun is not a second booking.)
  const rivals = scored.filter((x) => x.s >= best.s - 0.1 && normName(x.c.name) !== normName(best.c.name))
  if (rivals.length) return null
  if (best.s < 0.85 && scored.filter((x) => x.s >= 0.6 && normName(x.c.name) !== normName(best.c.name)).length) return null
  return best.c
}

export async function candidatesFor(db: SupabaseClient, date: string, opts: { bokun: boolean }): Promise<Candidate[]> {
  const [{ data: web }, { data: ota }] = await Promise.all([
    db.from('bookings').select('id, guest_name, guest_email, event_id, status, is_test').eq('event_date', date),
    db.from('ota_bookings').select('id, guest_name, guest_email, booking_status').eq('event_date', date),
  ])
  const out: Candidate[] = []
  for (const b of (web ?? []) as any[]) if (b.status === 'confirmed' && !b.is_test && b.guest_name) out.push({ kind: 'bookings', id: b.id, name: b.guest_name, email: classifyEmail(b.guest_email).email, eventId: b.event_id ?? null })
  for (const o of (ota ?? []) as any[]) if (o.guest_name && !['refunded', 'didnt_happen_refund_owed'].includes(o.booking_status ?? '')) out.push({ kind: 'ota_bookings', id: o.id, name: o.guest_name, email: null, eventId: null })
  if (opts.bokun && bokunConfigured()) {
    try {
      const { rows } = await fetchBokunBookings({ from: date, to: date })
      for (const r of rows) if (r.event_date === date && ACTIVE_STATUSES.has(r.status) && r.guest_name) out.push({ kind: 'bokun', id: r.bokun_booking_id, name: r.guest_name, email: null, eventId: null })
    } catch (e) { console.error('night join: Bókun read failed', e) }
  }
  return out
}

// Our own copy first; Bókun (live, read-only) only when that doesn't match.
async function findMatch(db: SupabaseClient, date: string, input: { name: string; email: string | null }) {
  const local = await candidatesFor(db, date, { bokun: false })
  const hit = pickMatch(input, local)
  if (hit) return hit
  return pickMatch(input, await candidatesFor(db, date, { bokun: true }))
}

const matchFields = (m: Candidate, now: Date) => ({
  status: 'matched', match_kind: m.kind, booking_id: m.kind === 'bokun' ? null : m.id, bokun_booking_id: m.kind === 'bokun' ? m.id : null,
  event_id: m.eventId, matched_name: m.name, matched_at: now.toISOString(),
})

export function cleanPhone(code: unknown, number: unknown): string | null {
  const raw = String(number ?? '').trim()
  const digits = raw.replace(/\D/g, '')
  const full = raw.startsWith('+') || raw.startsWith('00') ? digits.replace(/^00/, '') : `${String(code ?? '').replace(/\D/g, '')}${digits.replace(/^0+/, '')}`
  return full.length >= 8 && full.length <= 15 ? `+${full}` : null
}

export type PageState =
  | { state: 'form' }
  | { state: 'saved' | 'checking'; name: string; date: string; phone: string }
  | { state: 'join'; name: string; date: string; nightName: string; groupLink: string; meetUp: string | null; tonight: boolean }

export async function submitJoin(db: SupabaseClient, input: { name?: unknown; email?: unknown; code?: unknown; phone?: unknown; date?: unknown }, device: string, now = new Date()) {
  const name = String(input.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 80)
  const date = String(input.date ?? '')
  const phone = cleanPhone(input.code, input.phone)
  const e = classifyEmail(String(input.email ?? '').trim())
  const email = e.kind === 'real' ? e.email : null
  const today = bangkokToday(now)
  if (name.length < 2) return { status: 400, error: 'Please add the name on your booking.' }
  if (!phone) return { status: 400, error: 'Please add your WhatsApp number so we can send you the link.' }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today || date > addDays(today, 365)) return { status: 400, error: 'Please pick the date you booked.' }
  if (isMonday(date)) return { status: 400, error: 'We don’t run on Mondays — please check your booking date.' }
  const { data: recent } = await db.from('night_joins').select('id').eq('device_hash', device).gte('created_at', new Date(now.getTime() - 86400_000).toISOString())
  if ((recent ?? []).length >= 8) return { status: 429, error: 'Too many tries — please message us on WhatsApp.' }

  const m = await findMatch(db, date, { name, email })
  const row: Record<string, unknown> = {
    name, email, phone, event_date: date, device_hash: device, created_at: now.toISOString(), updated_at: now.toISOString(),
    checks: 1, last_checked_at: now.toISOString(), ...(m ? matchFields(m, now) : { status: 'pending' }),
  }
  if (m && email) row.guest_id = await ensureGuest(db, { email, name, phone }).catch(() => null)
  const { error } = await db.from('night_joins').insert(row)
  if (error) return { status: 500, error: 'Couldn’t save — please try again.' }
  return { status: 200, body: await pageState(db, device, now) }
}

const NIGHT_COLS = 'id, event_date, night_slug, night_name, whatsapp_group_link, meet_up_location, is_open, operation_verdict, capacity'
export async function nightOn(db: SupabaseClient, date: string, eventId: string | null) {
  if (eventId) {
    const { data } = await db.from('event_dates').select(NIGHT_COLS).eq('id', eventId).maybeSingle()
    if (data) return data as any
  }
  const { data: product } = await db.from('products').select('id').eq('slug', BCC_PRODUCT_SLUG).maybeSingle()
  if (!product) return null
  const { data: rows } = await db.from('event_dates').select(NIGHT_COLS).eq('product_id', (product as any).id).eq('event_date', date)
  const list = (rows ?? []) as any[]
  return list.find((r) => r.whatsapp_group_link) ?? list.find((r) => r.is_open) ?? list[0] ?? null
}

// Matched earlier, but is that booking still on for this date? Cancelled or
// moved bookings must not open the group. If it can't be read, assume it is.
async function activeIds(db: SupabaseClient, date: string, rows: any[]): Promise<Set<string>> {
  const ids = (kind: string) => Array.from(new Set(rows.filter((r) => r.match_kind === kind && r.booking_id).map((r) => String(r.booking_id))))
  const web = ids('bookings'), ota = ids('ota_bookings')
  const [w, o] = await Promise.all([
    web.length ? db.from('bookings').select('id, status, event_date').in('id', web) : { data: [], error: null },
    ota.length ? db.from('ota_bookings').select('id, booking_status, event_date').in('id', ota) : { data: [], error: null },
  ])
  if (w.error || o.error) { console.error('night join: booking check failed', w.error ?? o.error); return new Set([...web, ...ota]) }
  return new Set([
    ...((w.data ?? []) as any[]).filter((b) => b.status === 'confirmed' && b.event_date === date).map((b) => String(b.id)),
    ...((o.data ?? []) as any[]).filter((b) => !['refunded', 'didnt_happen_refund_owed'].includes(b.booking_status ?? '') && b.event_date === date).map((b) => String(b.id)),
  ])
}
const stillOn = (r: any, active: Set<string>) => !['bookings', 'ota_bookings'].includes(r.match_kind) || !r.booking_id || active.has(String(r.booking_id))

// What this phone sees on /night.
export async function pageState(db: SupabaseClient, device: string | null, now = new Date()): Promise<PageState> {
  if (!device) return { state: 'form' }
  const today = bangkokToday(now)
  const { data } = await db.from('night_joins').select('*').eq('device_hash', device).gte('event_date', today)
  const rows = ((data ?? []) as any[]).filter((r) => r.status !== 'ignored').sort((a, b) => a.event_date.localeCompare(b.event_date) || b.created_at.localeCompare(a.created_at))
  const r = rows.find((x) => x.status === 'matched') ?? rows[0]
  if (!r) return { state: 'form' }
  if (r.status === 'pending') return { state: 'checking', name: r.name, date: r.event_date, phone: r.phone }
  const night = await nightOn(db, r.event_date, r.event_id)
  if (night?.whatsapp_group_link) {
    if (!stillOn(r, await activeIds(db, r.event_date, [r]))) return { state: 'checking', name: r.name, date: r.event_date, phone: r.phone }
    return { state: 'join', name: r.name, date: r.event_date, nightName: night.night_name, groupLink: night.whatsapp_group_link, meetUp: night.meet_up_location ?? null, tonight: r.event_date === today }
  }
  return { state: 'saved', name: r.name, date: r.event_date, phone: r.phone }
}

// Every 15 minutes (only while something waits): re-check pending entries,
// reading Bókun once per date.
export async function recheckPending(db: SupabaseClient, now = new Date()) {
  const today = bangkokToday(now)
  const before = new Date(now.getTime() - RECHECK_MINUTES * 60_000).toISOString()
  const { data } = await db.from('night_joins').select('*').eq('status', 'pending').gte('event_date', today)
  const due = ((data ?? []) as any[]).filter((r) => !r.last_checked_at || r.last_checked_at <= before)
  const byDate = new Map<string, any[]>()
  for (const r of due) byDate.set(r.event_date, [...(byDate.get(r.event_date) ?? []), r])
  let matched = 0
  for (const [date, rows] of Array.from(byDate.entries())) {
    const cands = await candidatesFor(db, date, { bokun: true })
    for (const r of rows) {
      const m = pickMatch({ name: r.name, email: r.email }, cands)
      await db.from('night_joins').update({ ...(m ? matchFields(m, now) : {}), checks: (r.checks ?? 0) + 1, last_checked_at: now.toISOString(), updated_at: now.toISOString() }).eq('id', r.id).eq('status', 'pending')
      if (m) matched++
    }
  }
  return { checked: due.length, matched }
}

// ── Owner ───────────────────────────────────────────────────────────────────
export function waMessage(name: string, link: string, date: string, nightName: string | null, now = new Date()) {
  const first = String(name).trim().split(/\s+/)[0] || 'there'
  if (date === bangkokToday(now)) return `Hi ${first}! 🎉 Here’s the WhatsApp group for tonight’s Bangkok Club Crawl:\n${link}\n\nYour host is already inside and happy to help 😊 See you at 9:30 PM sharp!`
  // Sent before the day: name the date, never "tonight".
  const day = new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
  const when = date === addDays(bangkokToday(now), 1) ? `tomorrow, ${day}` : day
  return `Hi ${first}! 🎉 Here’s the WhatsApp group for ${nightName ?? 'Bangkok Club Crawl'}:\n${link}\n\n📅 It’s ${when}, 9:30 PM sharp. See you there! 😊`
}
export const waLink = (phone: string, text: string) => `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(noEmoji(text))}`

// One person, one line (owner, 30 Dec 2026): guests often check in twice.
// Same WhatsApp number, or same name with the same booking or email (they
// fixed a wrong number). Friends on one booking have their own number and name,
// so they stay separate. Every entry is kept, so each phone's page still works.
export function samePerson(a: any, b: any): boolean {
  if (a.phone === b.phone) return true
  const name = normName(a.name)
  if (!name || name !== normName(b.name)) return false
  return (!!a.email && a.email === b.email) || (!!a.booking_id && a.booking_id === b.booking_id)
}
export function groupPeople(rows: any[]): any[][] {
  const groups: any[][] = []
  for (const r of rows.filter((x) => x.status !== 'ignored')) {
    const hits = groups.filter((g) => g.some((x) => samePerson(x, r)))
    const merged = [...hits.flat(), r]
    for (const h of hits) groups.splice(groups.indexOf(h), 1)
    groups.push(merged)
  }
  return groups
}
// The entry to show: matched before waiting, still booked before cancelled, then newest.
function mainEntry(g: any[], active?: Set<string>) {
  const rank = (r: any) => (r.status !== 'matched' ? 0 : active && !stillOn(r, active) ? 1 : 2)
  return [...g].reverse().sort((a, b) => rank(b) - rank(a) || b.created_at.localeCompare(a.created_at))[0]
}
const sentFor = (g: any[], main: any) => g.filter((r) => r.phone === main.phone && r.sent_at).map((r) => r.sent_at).sort().at(-1) ?? null

/** One line per person who checked in for a date (ignored ones left out). */
export async function personLines(db: SupabaseClient, date: string, night: any) {
  const { data, error } = await db.from('night_joins').select('*').eq('event_date', date)
  if (error) throw error
  const rows = ((data ?? []) as any[]).sort((a, b) => a.created_at.localeCompare(b.created_at))
  const link = night?.whatsapp_group_link ?? null
  const active = await activeIds(db, date, rows.filter((r) => r.status === 'matched'))
  return groupPeople(rows).map((g) => {
    const r = mainEntry(g, active)
    return {
      id: r.id as string, name: r.name as string, email: r.email, phone: r.phone as string, status: r.status as 'matched' | 'pending',
      cancelled: r.status === 'matched' && !stillOn(r, active), matchedName: r.matched_name, matchKind: r.match_kind, bookingId: r.booking_id, bokunId: r.bokun_booking_id,
      sentAt: sentFor(g, r), joinedAt: g.map((x) => x.joined_at).filter(Boolean).sort().at(-1) ?? null, createdAt: g.map((x) => x.created_at).sort()[0] as string,
      waUrl: link ? waLink(r.phone, waMessage(r.name, link, date, night?.night_name ?? null)) : null,
    }
  }).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export async function ownerList(db: SupabaseClient, date: string) {
  const night = await nightOn(db, date, null)
  const people = await personLines(db, date, night)
  const pending = people.filter((r) => r.status === 'pending')
  return {
    date, nightName: night?.night_name ?? null, groupLink: night?.whatsapp_group_link ?? null,
    matched: people.filter((r) => r.status === 'matched'),
    pending,
    candidates: pending.length ? (await candidatesFor(db, date, { bokun: false })).map((c) => ({ kind: c.kind, id: c.id, name: c.name })) : [],
  }
}

export async function ownerAction(db: SupabaseClient, input: { id: string; action: 'match' | 'ignore' | 'sent'; kind?: string; bookingId?: string; name?: string }, now = new Date()) {
  const { data } = await db.from('night_joins').select('*').eq('id', input.id).maybeSingle()
  const r = data as any
  if (!r) return { status: 404, error: 'Not found.' }
  // The list shows one line per person, so act on all their check-ins.
  const { data: sameNight } = await db.from('night_joins').select('*').eq('event_date', r.event_date)
  const mine = groupPeople((sameNight ?? []) as any[]).find((g) => g.some((x) => x.id === r.id)) ?? [r]
  const ids = (keep: (x: any) => boolean) => Array.from(new Set([r.id, ...mine.filter(keep).map((x) => x.id)]))
  if (input.action === 'ignore') {
    await db.from('night_joins').update({ status: 'ignored', updated_at: now.toISOString() }).in('id', ids(() => true))
    return { status: 200 }
  }
  if (input.action === 'sent') {
    if (r.status !== 'matched') return { status: 409, error: 'Only matched guests get the link.' }
    await db.from('night_joins').update({ sent_at: now.toISOString(), updated_at: now.toISOString() }).in('id', ids((x) => x.status === 'matched' && x.phone === r.phone))
    return { status: 200 }
  }
  // Owner match: to a booking on that date (or "I know this guest").
  const kind = input.kind === 'bookings' || input.kind === 'ota_bookings' ? input.kind : 'owner'
  let eventId: string | null = null
  if (kind === 'bookings') {
    const { data: b } = await db.from('bookings').select('event_id, event_date').eq('id', String(input.bookingId ?? '')).maybeSingle()
    if (!b || (b as any).event_date !== r.event_date) return { status: 400, error: 'Pick a booking on that date.' }
    eventId = (b as any).event_id ?? null
  }
  await db.from('night_joins').update({ status: 'matched', match_kind: kind, booking_id: kind === 'owner' ? null : String(input.bookingId ?? '') || null, event_id: eventId, matched_name: input.name ?? r.name, matched_at: now.toISOString(), updated_at: now.toISOString() }).in('id', ids((x) => x.status === 'pending'))
  return { status: 200 }
}

// Mission Control: numbers still unmatched by 5 PM on the day; matched guests
// waiting for the link once the group exists.
export async function joinTodos(db: SupabaseClient, now = new Date()) {
  const today = bangkokToday(now)
  const { data } = await db.from('night_joins').select('*').eq('event_date', today)
  const all = (data ?? []) as any[]
  const active = await activeIds(db, today, all.filter((r) => r.status === 'matched'))
  const rows = groupPeople(all).map((g) => { const main = mainEntry(g, active); return { ...main, sent_at: sentFor(g, main) } })
    .filter((r) => r.status !== 'matched' || stillOn(r, active))
  const pending = bangkokHour(now) >= OWNER_CHECK_HOUR ? rows.filter((r) => r.status === 'pending').length : 0
  const night = rows.length ? await nightOn(db, today, null) : null
  const toSend = night?.whatsapp_group_link ? rows.filter((r) => r.status === 'matched' && !r.sent_at).length : 0
  return { today, pending, toSend }
}
