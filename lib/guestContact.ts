import type { SupabaseClient } from '@supabase/supabase-js'

// Contact details for the side panel's Bookings tab. What the guest typed in
// at online check-in (/night) wins, because it is the newest and comes from
// the guest; otherwise the booking's own details, then Bókun's copy (OTA).

export interface CheckinInfo { at: string; name: string | null; email: string | null; phone: string | null }
export interface GuestContact { whatsapp: string | null; email: string | null; checkin: CheckinInfo | null }

const clean = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.trim() : ''
  return s ? s : null
}
const upper = (v: unknown) => String(v ?? '').trim().toUpperCase()

export function contactFor(p: {
  phone?: string | null; email?: string | null
  bokunPhone?: string | null; bokunEmail?: string | null
  checkin?: CheckinInfo | null
}): GuestContact {
  const c = p.checkin ?? null
  return {
    whatsapp: clean(c?.phone) ?? clean(p.phone) ?? clean(p.bokunPhone),
    email: clean(c?.email) ?? clean(p.email) ?? clean(p.bokunEmail),
    checkin: c,
  }
}

// Keeps the newest check-in per key.
function keepNewest(map: Map<string, CheckinInfo>, key: string, info: CheckinInfo) {
  const had = map.get(key)
  if (!had || had.at < info.at) map.set(key, info)
}

// Adds `contact` to each website and OTA booking of one night. Never throws:
// on any read problem the booking's own details are still shown.
export async function attachContacts(db: SupabaseClient, bookings: any[], otaBookings: any[]): Promise<void> {
  const checkins = new Map<string, CheckinInfo>()   // "bookings:<id>" | "ota_bookings:<id>" | "ref:<CODE>"
  const bokun = new Map<string, { phone: string | null; email: string | null }>() // by platform or Bókun code
  const refs = otaBookings.map((o) => upper(o.booking_ref)).filter(Boolean)
  try {
    const ids = [...bookings.map((b) => b.id), ...otaBookings.map((o) => o.id)]
    const [direct, bokPlat, bokCode] = await Promise.all([
      ids.length
        ? db.from('night_joins').select('match_kind, booking_id, name, email, phone, created_at, updated_at').eq('status', 'matched').in('booking_id', ids)
        : Promise.resolve({ data: [] as any[] }),
      refs.length ? db.from('bokun_bookings').select('bokun_booking_id, platform_code, bokun_code, phone, email').in('platform_code', refs) : Promise.resolve({ data: [] as any[] }),
      refs.length ? db.from('bokun_bookings').select('bokun_booking_id, platform_code, bokun_code, phone, email').in('bokun_code', refs) : Promise.resolve({ data: [] as any[] }),
    ])
    const info = (j: any): CheckinInfo => ({ at: j.updated_at ?? j.created_at, name: clean(j.name), email: clean(j.email), phone: clean(j.phone) })
    for (const j of (direct.data ?? []) as any[]) keepNewest(checkins, `${j.match_kind}:${j.booking_id}`, info(j))

    const refByBokunId = new Map<string, string>()
    for (const k of [...((bokPlat.data ?? []) as any[]), ...((bokCode.data ?? []) as any[])]) {
      const v = { phone: clean(k.phone), email: clean(k.email) }
      for (const code of [upper(k.platform_code), upper(k.bokun_code)]) {
        if (!code || !refs.includes(code)) continue
        bokun.set(code, v)
        refByBokunId.set(String(k.bokun_booking_id), code)
      }
    }
    // Guests matched straight to Bókun (before the booking was on the dashboard).
    if (refByBokunId.size) {
      const { data: viaBokun } = await db.from('night_joins').select('bokun_booking_id, name, email, phone, created_at, updated_at')
        .eq('status', 'matched').eq('match_kind', 'bokun').in('bokun_booking_id', Array.from(refByBokunId.keys()))
      for (const j of (viaBokun ?? []) as any[]) {
        const ref = refByBokunId.get(String(j.bokun_booking_id))
        if (ref) keepNewest(checkins, `ref:${ref}`, info(j))
      }
    }
  } catch { /* show the booking's own details */ }

  for (const b of bookings) {
    b.contact = contactFor({ phone: b.guest_whatsapp ?? b.guest_phone, email: b.guest_email, checkin: checkins.get(`bookings:${b.id}`) })
  }
  for (const o of otaBookings) {
    const ref = upper(o.booking_ref)
    const a = checkins.get(`ota_bookings:${o.id}`), r = ref ? checkins.get(`ref:${ref}`) : undefined
    const checkin = a && r ? (a.at >= r.at ? a : r) : a ?? r ?? null
    const k = ref ? bokun.get(ref) : undefined
    o.contact = contactFor({ email: o.guest_email, bokunPhone: k?.phone, bokunEmail: k?.email, checkin })
  }
}
