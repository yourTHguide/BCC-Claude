import type { SupabaseClient } from '@supabase/supabase-js'
import { CREDIT_AFTER_H, optionLink } from '@/lib/bookingOptions'

// Guest answers for one night: every choice link sent to its guests that is
// still open, or was settled in the last 48 h, as one line each for the
// night panel (Plan tab card, Bookings flags) and Mission Control.

import { RECENT_H, answerFlag, type Answer, type AnswerState } from '@/lib/nightAnswerFlags'
export * from '@/lib/nightAnswerFlags'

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
