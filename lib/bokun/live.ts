import type { SupabaseClient } from '@supabase/supabase-js'
import { bangkokNow, isCancelledEvent } from '@/lib/bookingAvailability'
import { loadVanNight } from '@/lib/vanData'
import { BIG_VAN_SEATS, VAN_MIN, VAN_SEATS, capacityFor } from '@/lib/vans'
import { followBokunDate, importBookings, markCancelledFromBokun, openNight, useBokunCount } from './importer'
import type { DatePlan } from './plan'

// Bókun LIVE sync (owner, 8 Dec 2026). Runs only when BOKUN_SYNC_MODE=live;
// otherwise the sync stays in shadow mode (copy + log only). For tonight and
// future nights:
//   - a new confirmed booking is imported onto its date (night created OFF if missing)
//   - a changed guest count takes Bókun's number
//   - a date changed in Bókun moves the booking, unless the team moved it
//     (then the owner gets a "check this" note)
//   - cancelled in Bókun before the night: marked refunded, seats freed;
//     on the night itself: left for the owner (same-day = non-refundable)
//   - a night OFF with 4+ OTA guests is switched ON, once (if the owner
//     switches it OFF again, it stays OFF)
//   - over 10 guests: Van 2 goes on sale, once (never if the owner closed
//     Van 2 or chose one bigger van). It still needs 4 guests to run.
//   - more guests than seats: owner alert, once per night
// Past nights are never changed. Every step is written to ops_activity.

export const syncMode = (): 'shadow' | 'live' => (process.env.BOKUN_SYNC_MODE === 'live' ? 'live' : 'shadow')

export interface Activity {
  kind: 'imported' | 'guests_changed' | 'moved' | 'cancelled' | 'night_opened' | 'van2_opened' | 'over_capacity' | 'needs_owner'
  summary: string
  eventId?: string | null
  eventDate?: string | null
  ref?: string | null
  detail?: Record<string, unknown>
  onceKey?: string
  alert?: boolean            // goes in the owner email
}

// Writes the activity row. With a onceKey, returns false (and writes nothing)
// if that step already happened.
export async function recordActivity(db: SupabaseClient, source: 'bokun_sync' | 'vans', a: Activity): Promise<boolean> {
  const { error } = await db.from('ops_activity').insert({
    source, kind: a.kind, summary: a.summary, event_id: a.eventId ?? null, event_date: a.eventDate ?? null,
    ref: a.ref ?? null, detail: a.detail ?? {}, once_key: a.onceKey ?? null,
  })
  if (error?.code === '23505') return false
  if (error) throw error
  return true
}

// Undo a claim when the step itself failed, so the next run tries again.
async function releaseOnce(db: SupabaseClient, onceKey: string) {
  await db.from('ops_activity').delete().eq('once_key', onceKey)
}

// Vercel stops the function at 60 s. Each step stops early when its time is
// up; whatever is left is picked up by the next run (every step is safe to
// repeat: imports are matched by booking code, one-off steps by once_key).
export type Deadline = number   // Date.now() value after which no new step starts
const outOfTime = (deadline?: Deadline) => deadline != null && Date.now() > deadline

const msg = (e: any) => String(e?.message ?? e).slice(0, 200)

// Step 1: bring the dashboard in line with Bókun.
export async function applyBokunChanges(db: SupabaseClient, plan: DatePlan[], now = new Date(), deadline?: Deadline) {
  const today = bangkokNow(now).date
  const done: Activity[] = []
  const errors: string[] = []
  let unfinished = false
  const log = async (a: Activity) => { if (await recordActivity(db, 'bokun_sync', a)) done.push(a) }

  for (const p of plan.filter((x) => x.date >= today)) {
    if (outOfTime(deadline)) { unfinished = true; break }
    if (p.newBookings.length) {
      try {
        const r = await importBookings(db, p.date, p.newBookings.map((b) => b.bokunId), now)
        if (r.imported.length) {
          const guests = p.newBookings.filter((b) => r.imported.includes(b.code)).reduce((s, b) => s + b.guests, 0)
          await log({ kind: 'imported', eventId: r.night.id, eventDate: p.date, ref: r.imported.join(', '),
            summary: `Imported ${r.imported.length} Bókun booking${r.imported.length === 1 ? '' : 's'} (${guests || '?'} guests) onto ${r.night.name}, ${p.date}${r.night.created ? ' (night created, OFF)' : ''}`,
            detail: { refs: r.imported, createdNight: r.night.created } })
        }
      } catch (e) { errors.push(`${p.date} import: ${msg(e)}`) }
    }
    for (const i of p.issues) {
      try {
        if (i.kind === 'guests_differ' && i.otaId && i.bokunId) {
          const r = await useBokunCount(db, i.otaId, i.bokunId)
          await log({ kind: 'guests_changed', eventDate: p.date, ref: r.ref, summary: `${r.ref}: guests ${r.from} → ${r.to} (changed in Bókun)`, detail: r })
        } else if (i.kind === 'cancelled_in_bokun' && i.otaId && i.onDate) {
          if (i.onDate > today) {
            const r = await markCancelledFromBokun(db, i.otaId, i.code ?? '', now)
            if (!r.unchanged) await log({ kind: 'cancelled', eventDate: i.onDate, ref: r.ref, summary: `${r.ref}: cancelled in Bókun, ${r.guests} seat(s) freed on ${i.onDate}`, detail: r })
          } else if (i.onDate === today) {
            await log({ kind: 'needs_owner', eventDate: i.onDate, ref: i.code, alert: true, onceKey: `cancel_today:${i.otaId}`,
              summary: `${i.code}: cancelled in Bókun on the night itself. Same-day cancellations are non-refundable: mark it no-show, late-cancel or refunded on the night.` })
          }
        } else if (i.kind === 'moved' && i.otaId && i.onDate) {
          if (!i.ownerMoved) {
            if (i.onDate >= today) {
              const r = await followBokunDate(db, i.otaId, p.date)
              if (!r.unchanged) await log({ kind: 'moved', eventId: r.night?.id ?? null, eventDate: p.date, ref: r.ref, summary: `${r.ref}: date changed in Bókun, moved ${r.from} → ${r.to}${r.created ? ' (night created, OFF)' : ''}`, detail: { from: r.from, to: r.to } })
            }
          } else if (i.bookedFor && i.bookedFor !== p.date) {
            await log({ kind: 'needs_owner', eventDate: p.date, ref: i.code, alert: true, onceKey: `date_changed:${i.otaId}:${p.date}`,
              summary: `${i.code}: you moved it to ${i.onDate}, but Bókun now has it on ${p.date}. Check with the guest which night is right.` })
          }
        }
      } catch (e) { errors.push(`${i.code ?? p.date}: ${msg(e)}`) }
    }
  }
  return { done, errors, unfinished }
}

// Van 2 and seat checks for one night. Also called after a manual import.
export async function checkVans(db: SupabaseClient, eventId: string, source: 'bokun_sync' | 'vans' = 'bokun_sync'): Promise<Activity[]> {
  const d = await loadVanNight(db, eventId)
  if (!d || isCancelledEvent(d.event)) return []
  const out: Activity[] = []
  const ev = d.event
  const night = `${ev.night_name}, ${ev.event_date}`
  let capacity: number | null = ev.capacity
  const bigVan = (ev.van_count ?? 1) === 1 && ev.capacity === BIG_VAN_SEATS
  if (d.taken > VAN_SEATS && (ev.van_count ?? 1) < 2 && ev.van2_state !== 'closed' && !bigVan) {
    const a: Activity = { kind: 'van2_opened', eventId: ev.id, eventDate: ev.event_date, alert: true, onceKey: `van2_open:${ev.id}`,
      summary: `${night}: ${d.taken} guests, so Van 2 is now on sale (20 seats). It still needs ${VAN_MIN[2]} guests to run; you decide at 7 PM.` }
    if (await recordActivity(db, source, a)) {
      capacity = capacityFor(2, 'open', d.taken)
      const { error } = await db.from('event_dates').update({ van_count: 2, van2_state: 'open', capacity }).eq('id', ev.id)
      if (error) { await releaseOnce(db, a.onceKey!); throw error }
      out.push(a)
    }
  }
  if (capacity != null && d.taken > capacity) {
    const a: Activity = { kind: 'over_capacity', eventId: ev.id, eventDate: ev.event_date, alert: true, onceKey: `over_capacity:${ev.id}`,
      summary: `${night}: ${d.taken} guests for ${capacity} seats. Check the OTA limits in Bókun and plan transport.` }
    if (await recordActivity(db, source, a)) out.push(a)
  }
  return out
}

// Step 2 (after reloading the plan): open nights and check vans.
export async function applyNightRules(db: SupabaseClient, plan: DatePlan[], now = new Date(), deadline?: Deadline) {
  const today = bangkokNow(now).date
  const done: Activity[] = []
  const errors: string[] = []
  let unfinished = false
  // Only nights that need something: OFF with enough OTA guests, or over one van.
  for (const p of plan.filter((x) => x.date >= today && x.night && (x.open.would || x.direct + x.otaGuestsAfter > VAN_SEATS))) {
    if (outOfTime(deadline)) { unfinished = true; break }
    const n = p.night!
    try {
      if (p.open.would) {
        const a: Activity = { kind: 'night_opened', eventId: n.id, eventDate: p.date, alert: true, onceKey: `auto_open:${n.id}`,
          summary: `${n.name}, ${p.date}: switched ON for website booking (${p.otaGuestsAfter} OTA guests).` }
        if (await recordActivity(db, 'bokun_sync', a)) {
          try { await openNight(db, n.id, now); done.push(a) }
          catch (e) { await releaseOnce(db, a.onceKey!); throw e }
        }
      }
      if (p.direct + p.otaGuestsAfter > VAN_SEATS) done.push(...(await checkVans(db, n.id)))
    } catch (e) { errors.push(`${n.name} ${p.date}: ${msg(e)}`) }
  }
  return { done, errors, unfinished }
}
