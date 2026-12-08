// Phase 3D vans (Nov 2026). Owner rules:
// - 10 guests + 1 host per van. Van 1 runs at 5 guests, van 2 at 4.
// - Everyone pays upfront; van 2 sells until the owner closes it.
// - Groups are never split: a party goes to van 1 if it fits whole, else van 2.
//   Seats aren't fixed; hosts can swap people on the night.
// - 7 PM: go / no-go for the night. 8 PM: reminder only if van 2 is still open
//   with guests. The owner decides; nothing is cancelled automatically.
// The capacity column stays the one seat gate: 2 vans = 20, 1 van = 10.
// Every Club Crawl night runs vans (owner, 28 Nov 2026); a night without a
// setting yet counts as 1 van.
// Owner, 8 Dec 2026: over 10 guests, Van 2 goes on sale by itself, but it
// still needs 4 to run. With 11–12 guests and Van 2 short, one bigger van
// (12 seats) takes everyone: stored as 1 van with capacity 12, Van 2 closed.

export const VAN_SEATS = 10
export const BIG_VAN_SEATS = 12
export const VAN_MIN = { 1: 5, 2: 4 } as const

// Seats in van 1: 12 when the night runs one bigger van, else 10.
export function van1SeatsFor(vanCount: number | null, capacity: number | null): number {
  return (vanCount ?? 1) === 1 && capacity === BIG_VAN_SEATS ? BIG_VAN_SEATS : VAN_SEATS
}

export interface Party { id: string; table: 'bookings' | 'ota_bookings'; quantity: number; createdAt: string }

export interface VanSplit {
  van1: Party[]
  van2: Party[]
  over: Party[]          // more guests than seats (e.g. OTA oversold)
  van1Guests: number
  van2Guests: number
}

// Booking order; a party goes in van 1 if it fits whole, otherwise van 2.
export function splitVans(parties: Party[], vanCount: number, van1Seats: number = VAN_SEATS): VanSplit {
  const sorted = [...parties].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
  const out: VanSplit = { van1: [], van2: [], over: [], van1Guests: 0, van2Guests: 0 }
  for (const p of sorted) {
    if (out.van1Guests + p.quantity <= van1Seats) { out.van1.push(p); out.van1Guests += p.quantity }
    else if (vanCount >= 2 && out.van2Guests + p.quantity <= VAN_SEATS) { out.van2.push(p); out.van2Guests += p.quantity }
    else out.over.push(p)
  }
  return out
}

export interface VanStatus {
  vanCount: number
  van1: { guests: number; min: number; ok: boolean; seats: number }
  van2: { guests: number; min: number; ok: boolean; state: 'open' | 'running' | 'closed' } | null
  over: number
  needsDecision: boolean  // van 1 short, or van 2 has guests and is still open
}

export function vanStatus(split: VanSplit, vanCount: number, van2State: 'open' | 'running' | 'closed', van1Seats: number = VAN_SEATS): VanStatus {
  const van1 = { guests: split.van1Guests, min: VAN_MIN[1], ok: split.van1Guests >= VAN_MIN[1], seats: van1Seats }
  const van2 = vanCount >= 2 ? { guests: split.van2Guests, min: VAN_MIN[2], ok: split.van2Guests >= VAN_MIN[2], state: van2State } : null
  return {
    vanCount, van1, van2, over: split.over.reduce((s, p) => s + p.quantity, 0),
    needsDecision: !van1.ok || (!!van2 && van2.guests > 0 && van2.state === 'open'),
  }
}

// Capacity that matches the van setting. Closing van 2 keeps the seats already
// sold (so nobody is pushed out) and stops further sales.
export function capacityFor(vanCount: number | null, van2State: string, taken: number): number {
  if (!vanCount || vanCount === 1) return Math.max(VAN_SEATS, taken)
  return van2State === 'closed' ? Math.max(VAN_SEATS, taken) : VAN_SEATS * 2
}

// What the booking page tells guests (public): seats only when low, plus the
// van 2 unlock message. Based on the total taken (exact grouping is the host's job).
export function vanMessage(vanCount: number | null, van2State: string, capacity: number | null, taken: number): string | null {
  const left = capacity != null ? Math.max(0, capacity - taken) : null
  const vans = vanCount ?? 1
  const van1Left = Math.max(0, VAN_SEATS - taken)
  // One van: just "Only N spots left". Two vans: say which van.
  if (vans < 2) return left != null && left > 0 && left <= 4 ? `🔥 Only ${left} spot${left === 1 ? '' : 's'} left` : null
  if (van1Left > 0) return van1Left <= 4 ? `🔥 Only ${van1Left} spot${van1Left === 1 ? '' : 's'} left in Van 1` : null
  if (van2State === 'closed') return null
  const van2Guests = taken - VAN_SEATS
  if (van2Guests < VAN_MIN[2]) {
    const need = VAN_MIN[2] - van2Guests
    return van2Guests > 0
      ? `🚐 Van 2 is filling up — ${van2Guests} already in, just need ${need} more and it’s on!`
      : `🚐 Van 1 is full! Book your spot in Van 2 — just need ${need} more and it’s on`
  }
  return left != null && left <= 4 ? `Van 2 is rolling! 🎉 Only ${left} spot${left === 1 ? '' : 's'} left` : 'Van 2 is rolling! 🎉'
}

// The 7 PM suggestion for a night (owner rules, 8 Dec 2026). The owner still
// decides (Founder Discretion replaces the strict minimum of 5).
export type VanAdviceKind = 'none' | 'under_min' | 'run_one' | 'run_two' | 'bigger_van' | 'owner_call'
export interface VanAdvice { kind: VanAdviceKind; text: string }

export function vanAdvice(s: VanStatus): VanAdvice {
  const total = s.van1.guests + (s.van2?.guests ?? 0) + s.over
  const van2 = s.van2 && s.van2.state !== 'closed' ? s.van2 : null
  if (total === 0) return { kind: 'none', text: 'No guests yet.' }
  if (total < VAN_MIN[1]) return { kind: 'under_min', text: `${total} guest${total === 1 ? '' : 's'} (under ${VAN_MIN[1]}): your call — run it, or send everyone their options.` }
  if (total <= VAN_SEATS) return { kind: 'run_one', text: `${total} guests: run 1 van.` }
  if (van2 && van2.guests >= VAN_MIN[2]) return { kind: 'run_two', text: `Van 2 has ${van2.guests} (needs ${VAN_MIN[2]}): run 2 vans.` }
  if (total <= BIG_VAN_SEATS) {
    if (s.vanCount === 1 && s.van1.seats === BIG_VAN_SEATS) return { kind: 'run_one', text: `${total} guests in one bigger van (12 seats).` }
    return { kind: 'bigger_van', text: `${total} guests: one bigger van (12 seats) takes everyone, nobody moves. Sales stop at 12.` }
  }
  return { kind: 'owner_call', text: `${total} guests, Van 2 has ${s.van2?.guests ?? total - VAN_SEATS} (needs ${VAN_MIN[2]}): your call — run Van 2 anyway, or send Van 2 guests their options.` }
}
