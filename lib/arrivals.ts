// Group check-in (Dec 2026): a booking of 3 can have 2 people arrive.
// arrived_count is how many came; older rows have none, and there
// 'checked_in' means the whole booking came.
export function peopleHere(row: { status?: string | null; attendance_status?: string | null; arrived?: number | null; arrived_count?: number | null; quantity?: number | null }): number {
  const qty = Math.max(0, row.quantity ?? 0)
  const arrived = row.arrived ?? row.arrived_count
  if (arrived != null) return Math.min(qty, Math.max(0, arrived))
  // attendance_status (DB rows) wins over status (door-list rows use status for attendance).
  const st = row.attendance_status !== undefined ? row.attendance_status : row.status
  return st === 'checked_in' ? qty : 0
}

// The attendance fields to save for "n of this booking are here".
export function arrivalUpdate(n: number, quantity: number) {
  const arrived = Math.min(Math.max(0, Math.round(n)), Math.max(1, quantity))
  return { arrived_count: arrived, attendance_status: arrived > 0 ? 'checked_in' : 'expected' }
}

// Next morning (9 AM job): on last night's Club Crawl nights where the host
// used check-in, bookings nobody checked in become no-shows. Groups where only
// some came keep their "2 of 3" (the missing one counts as a no-show in
// reports). Nights where nobody was checked in are left alone, so a night
// without check-in isn't marked all no-show by mistake.
export async function markNoShows(db: any, now = new Date()) {
  const yesterday = new Date(now.getTime() + 7 * 3600_000 - 86400_000).toISOString().slice(0, 10)
  let marked = 0
  for (const table of ['bookings', 'ota_bookings'] as const) {
    let q = db.from(table).select('id, night_slug, attendance_status').eq('event_date', yesterday)
    if (table === 'bookings') q = q.eq('status', 'confirmed')
    const { data } = await q
    const rows = (data ?? []) as any[]
    const used = new Set(rows.filter((r) => r.attendance_status === 'checked_in').map((r) => r.night_slug))
    const { data: otherTable } = await db.from(table === 'bookings' ? 'ota_bookings' : 'bookings').select('night_slug, attendance_status').eq('event_date', yesterday)
    for (const r of (otherTable ?? []) as any[]) if (r.attendance_status === 'checked_in') used.add(r.night_slug)
    const ids = rows.filter((r) => used.has(r.night_slug) && (r.attendance_status ?? 'expected') === 'expected').map((r) => r.id)
    if (ids.length) {
      const { error } = await db.from(table).update({ attendance_status: 'no_show', arrived_count: 0 }).in('id', ids)
      if (!error) marked += ids.length
    }
  }
  return { date: yesterday, marked }
}
