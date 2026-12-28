// Seats held on nights while guests pay the difference to move there
// (lib/upgrades.ts). No Stripe import here: the public calendar uses this.
type Db = any

/** Seats held on nights by open requests, keyed `${date}|${slug}`. */
export async function heldSeats(db: Db, dates: string[], opts: { excludeBookingId?: string } = {}, now = new Date()): Promise<Map<string, number>> {
  const held = new Map<string, number>()
  const { data, error } = await db.from('booking_upgrades').select('booking_id, target_event_date, target_night_slug, quantity')
    .in('target_event_date', dates).eq('status', 'open').gt('hold_until', now.toISOString())
  // A problem reading holds must never take the booking calendar down.
  if (error) { console.error('heldSeats: could not read booking_upgrades', error); return held }
  for (const u of (data ?? []) as any[]) {
    if (opts.excludeBookingId && u.booking_id === opts.excludeBookingId) continue
    const k = `${u.target_event_date}|${u.target_night_slug}`
    held.set(k, (held.get(k) ?? 0) + (u.quantity ?? 0))
  }
  return held
}
