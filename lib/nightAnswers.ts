import type { SupabaseClient } from '@supabase/supabase-js'
import { CREDIT_AFTER_H, optionLink } from '@/lib/bookingOptions'

// Guest answers for one night: every choice link sent to its guests that is
// still open, or was settled in the last 48 h, as one line each for the
// night panel (Plan tab card, Bookings flags) and Mission Control.

export const RECENT_H = 48

export type AnswerState = 'waiting' | 'chosen' | 'done'
export type Tone = 'grey' | 'orange' | 'green' | 'blue'
export interface Answer {
  optionId: string; bookingId: string; eventId: string
  guestName: string; quantity: number; totalPaid: number
  reason: string; state: AnswerState; choice: string | null; resolution: string | null
  byGuest: boolean            // settled by the guest's own tap (not by you or the 48 h rule)
  proposedDate: string | null; wantedDate: string | null; wantedEventId: string | null; note: string | null
  sentAt: string; chosenAt: string | null; resolvedAt: string | null
  hoursLeft: number | null    // until it becomes credit (waiting only)
  link: string; phone: string | null
  flag: string; tone: Tone    // e.g. "Wants a refund · ฿3,600"
}

const baht = (n: number) => `฿${Math.round(n ?? 0).toLocaleString('en-US')}`
export function shortDate(d: string | null | undefined): string {
  if (!d) return ''
  const [y, m, day] = d.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

// The one-line flag for an answer. Pure, so it is tested on its own.
export function answerFlag(a: Pick<Answer, 'state' | 'choice' | 'resolution' | 'byGuest' | 'reason' | 'proposedDate' | 'wantedDate' | 'totalPaid' | 'hoursLeft'>): { flag: string; tone: Tone } {
  if (a.state === 'waiting') {
    const what = a.reason === 'date_proposal' && a.proposedDate ? `Proposed ${shortDate(a.proposedDate)}` : 'Options sent'
    return { flag: `🕒 ${what} · no answer yet${a.hoursLeft != null ? ` · credit in ${a.hoursLeft} h` : ''}`, tone: 'grey' }
  }
  if (a.state === 'chosen') {
    if (a.choice === 'refund') return { flag: `🟠 Wants a refund · ${baht(a.totalPaid)}`, tone: 'orange' }
    if (a.choice === 'move') return { flag: `🟠 Wants to move${a.wantedDate ? ` to ${shortDate(a.wantedDate)}` : ' (see note)'}`, tone: 'orange' }
    if (a.choice === 'credit') return { flag: `🟠 Chose credit · ${baht(a.totalPaid)}`, tone: 'orange' }
    return { flag: '🟠 Answered', tone: 'orange' }
  }
  if (a.resolution === 'moved') return { flag: a.byGuest ? `✅ Accepted ${shortDate(a.wantedDate ?? a.proposedDate)} · moved` : `✅ Moved to ${shortDate(a.wantedDate ?? a.proposedDate)}`, tone: 'green' }
  if (a.resolution === 'refunded') return { flag: `✅ Refunded · ${baht(a.totalPaid)}`, tone: 'green' }
  if (a.resolution === 'credited') return { flag: a.byGuest ? `💳 Chose credit · ${baht(a.totalPaid)}` : `💳 Kept as credit · ${baht(a.totalPaid)}`, tone: 'green' }
  return { flag: '✅ Settled', tone: 'green' }
}

// Settled by the guest's own tap: resolveOption writes "by guest …".
const byGuestNote = (note: string | null | undefined) => /^by guest/.test(note ?? '')

export async function loadAnswers(db: SupabaseClient, opts: { eventIds?: string[]; now?: Date }): Promise<Answer[]> {
  const now = opts.now ?? new Date()
  const since = new Date(now.getTime() - RECENT_H * 3600_000).toISOString()
  let q = db.from('booking_options')
    .select('id, booking_id, event_id, token, reason, sent_at, choice, proposed_event_id, preferred_event_id, preferred_date, preference_note, chosen_at, status, resolution, resolved_at, resolved_note')
  if (opts.eventIds) {
    if (!opts.eventIds.length) return []
    q = q.in('event_id', opts.eventIds)
  }
  const { data, error } = await q
  if (error) return []
  const rows = ((data ?? []) as any[]).filter((o) => o.status === 'sent' || o.status === 'chosen' || (o.status === 'resolved' && (o.resolved_at ?? '') >= since))
  if (!rows.length) return []

  const bIds = Array.from(new Set(rows.map((o) => o.booking_id)))
  const evIds = Array.from(new Set(rows.flatMap((o) => [o.proposed_event_id, o.preferred_event_id]).filter(Boolean)))
  const [{ data: bks }, { data: evs }] = await Promise.all([
    db.from('bookings').select('id, guest_name, guest_email, quantity, total_paid, guest_whatsapp, guest_phone').in('id', bIds),
    evIds.length ? db.from('event_dates').select('id, event_date').in('id', evIds) : Promise.resolve({ data: [] as any[] }),
  ])
  const bk = new Map(((bks ?? []) as any[]).map((b) => [b.id, b]))
  const evDate = new Map(((evs ?? []) as any[]).map((e) => [e.id, e.event_date as string]))

  return rows.map((o): Answer => {
    const b = bk.get(o.booking_id) ?? {}
    const state: AnswerState = o.status === 'resolved' ? 'done' : o.status === 'chosen' ? 'chosen' : 'waiting'
    const hoursLeft = state === 'waiting' ? Math.max(0, Math.round(CREDIT_AFTER_H - (now.getTime() - Date.parse(o.sent_at)) / 3600_000)) : null
    const a = {
      optionId: o.id, bookingId: o.booking_id, eventId: o.event_id,
      guestName: b.guest_name || b.guest_email || 'Guest', quantity: b.quantity ?? 1, totalPaid: b.total_paid ?? 0,
      reason: o.reason, state, choice: o.choice ?? null, resolution: o.resolution ?? null, byGuest: byGuestNote(o.resolved_note),
      proposedDate: o.proposed_event_id ? evDate.get(o.proposed_event_id) ?? null : null,
      wantedDate: (o.preferred_event_id ? evDate.get(o.preferred_event_id) : null) ?? o.preferred_date ?? (o.choice === 'accept' && o.proposed_event_id ? evDate.get(o.proposed_event_id) ?? null : null),
      wantedEventId: o.preferred_event_id ?? null, note: o.preference_note ?? null,
      sentAt: o.sent_at, chosenAt: o.chosen_at ?? null, resolvedAt: o.resolved_at ?? null, hoursLeft,
      link: optionLink(o.token), phone: b.guest_whatsapp || b.guest_phone || null,
    }
    return { ...a, ...answerFlag(a) }
  }).sort((x, y) => (x.state === 'chosen' ? 0 : x.state === 'waiting' ? 1 : 2) - (y.state === 'chosen' ? 0 : y.state === 'waiting' ? 1 : 2) || (y.chosenAt ?? y.resolvedAt ?? y.sentAt).localeCompare(x.chosenAt ?? x.resolvedAt ?? x.sentAt))
}
