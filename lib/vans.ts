// Phase 3D vans (Nov 2026). Owner rules:
// - 10 guests + 1 host per van. Van 1 runs at 5 guests, every extra van at 4.
// - Everyone pays upfront; the newest van sells until the owner closes it.
// - Groups stay together: a party goes to the first van it fits in whole.
//   Only when no van can take it whole but there are seats left (after
//   bigger vans) is it spread over the vans with room. Seats aren't fixed;
//   hosts can swap people on the night.
// - 7 PM: go / no-go for the night. 8 PM: reminder only if the newest van is
//   still open with guests. The owner decides; nothing is cancelled automatically.
// The capacity column stays the one seat gate: seats of all vans together.
// Every Club Crawl night runs vans (owner, 28 Nov 2026); a night without a
// setting yet counts as 1 van.
// Owner, 8 Dec 2026: over 10 guests, Van 2 goes on sale by itself, but it
// still needs 4 to run.
// Owner, 18 Dec 2026: up to 5 vans (50 seats, e.g. New Year's Eve). The owner
// adds Van 3, 4, 5 by hand. Vans before the newest one are running. If the
// newest van is short of 4, its guests fit into the vans before it by making
// some of them bigger vans (12 seats instead of 10). The first `big_vans`
// vans of a night are the bigger ones.

export const VAN_SEATS = 10
export const BIG_VAN_SEATS = 12
export const MAX_VANS = 5
export const VAN_MIN = { 1: 5, 2: 4 } as const
export const vanMin = (n: number) => (n === 1 ? VAN_MIN[1] : VAN_MIN[2])

export type VanState = 'open' | 'running' | 'closed'

export const clampVans = (n: number | null | undefined) => Math.min(MAX_VANS, Math.max(1, Math.round(Number(n) || 1)))

// How many of a night's vans are bigger (never more than the vans).
export function bigVansFor(vanCount: number | null, bigVans: number | null | undefined): number {
  return Math.min(clampVans(vanCount), Math.max(0, Math.round(Number(bigVans) || 0)))
}

// Seats per van: the first `bigVans` vans have 12, the rest 10.
export function vanSeats(vanCount: number | null, bigVans = 0): number[] {
  const n = clampVans(vanCount)
  return Array.from({ length: n }, (_, i) => (i < bigVans ? BIG_VAN_SEATS : VAN_SEATS))
}
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0)
export const totalSeats = (vanCount: number | null, bigVans = 0) => sum(vanSeats(vanCount, bigVans))

export interface Party { id: string; table: 'bookings' | 'ota_bookings'; quantity: number; createdAt: string }

export interface VanSplit {
  vans: Party[][]        // one list per van, Van 1 first
  guests: number[]
  over: Party[]          // more guests than seats (e.g. OTA oversold)
}

// Booking order; a party goes in the first van it fits in whole, else it is
// spread over the vans with room (same id, part of the quantity in each).
export function splitVans(parties: Party[], seats: number[]): VanSplit {
  const sorted = [...parties].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
  const out: VanSplit = { vans: seats.map(() => []), guests: seats.map(() => 0), over: [] }
  for (const p of sorted) {
    const i = seats.findIndex((s, k) => out.guests[k] + p.quantity <= s)
    if (i >= 0) { out.vans[i].push(p); out.guests[i] += p.quantity; continue }
    const free = seats.reduce((t, s, k) => t + s - out.guests[k], 0)
    if (free < p.quantity) { out.over.push(p); continue }
    let left = p.quantity
    seats.forEach((s, k) => {
      const take = Math.min(left, s - out.guests[k])
      if (take > 0) { out.vans[k].push({ ...p, quantity: take }); out.guests[k] += take; left -= take }
    })
  }
  return out
}

export interface VanInfo { n: number; guests: number; seats: number; big: boolean; min: number; ok: boolean; state: VanState }
export interface VanStatus {
  vanCount: number
  bigVans: number
  vans: VanInfo[]
  newest: VanInfo | null  // the last van when there are 2 or more: the one that sells, runs or closes
  over: number
  needsDecision: boolean  // van 1 short, or the newest van has guests and is still open
}

export function vanStatus(split: VanSplit, seats: number[], newestState: VanState): VanStatus {
  const n = seats.length
  const vans: VanInfo[] = seats.map((s, i) => {
    const guests = split.guests[i] ?? 0
    const min = vanMin(i + 1)
    return { n: i + 1, guests, seats: s, big: s === BIG_VAN_SEATS, min, ok: guests >= min, state: i === n - 1 && n >= 2 ? newestState : 'running' }
  })
  const newest = n >= 2 ? vans[n - 1] : null
  return {
    vanCount: n, bigVans: vans.filter((v) => v.big).length, vans, newest,
    over: split.over.reduce((s, p) => s + p.quantity, 0),
    needsDecision: !vans[0].ok || (!!newest && newest.guests > 0 && newest.state === 'open'),
  }
}

// Capacity that matches the van setting. Closing the newest van keeps the
// seats already sold (so nobody is pushed out) and stops further sales.
export function capacityFor(vanCount: number | null, bigVans: number, newestState: string, taken: number): number {
  const seats = vanSeats(vanCount, bigVans)
  if (seats.length === 1) return Math.max(seats[0], taken)
  return newestState === 'closed' ? Math.max(sum(seats.slice(0, -1)), taken) : sum(seats)
}

// The smallest change that drops the newest van: how many of the remaining
// vans must be bigger for everyone to fit. null when they can't all fit.
export function biggerVansPlan(vanCount: number, taken: number): { vanCount: number; bigVans: number; seats: number } | null {
  const keep = Math.max(1, clampVans(vanCount) - 1)
  const big = Math.max(0, Math.ceil((taken - VAN_SEATS * keep) / (BIG_VAN_SEATS - VAN_SEATS)))
  if (big > keep) return null
  return { vanCount: keep, bigVans: big, seats: totalSeats(keep, big) }
}

// What the booking page tells guests (public): seats only when low, plus the
// newest-van unlock message. Based on the total taken (exact grouping is the host's job).
export function vanMessage(vanCount: number | null, newestState: string, capacity: number | null, taken: number, bigVans = 0): string | null {
  const left = capacity != null ? Math.max(0, capacity - taken) : null
  const seats = vanSeats(vanCount, bigVans)
  const n = seats.length
  const spots = (k: number) => `${k} spot${k === 1 ? '' : 's'}`
  // One van: just "Only N spots left". More vans: say which van.
  if (n < 2) return left != null && left > 0 && left <= 4 ? `🔥 Only ${spots(left)} left` : null
  // The van that is filling now.
  let before = 0
  let i = 0
  for (; i < n; i++) { if (taken < before + seats[i]) break; before += seats[i] }
  if (i >= n) return null
  const van = i + 1
  if (van < n) {
    const vanLeft = before + seats[i] - taken
    if (vanLeft <= 4) return `🔥 Only ${spots(vanLeft)} left in Van ${van}`
    return van === 1 ? null : `Van ${van} is rolling! 🎉`
  }
  if (newestState === 'closed') return null
  const inVan = taken - before
  if (inVan < VAN_MIN[2]) {
    const need = VAN_MIN[2] - inVan
    return inVan > 0
      ? `🚐 Van ${van} is filling up — ${inVan} already in, just need ${need} more and it’s on!`
      : `🚐 Van ${van - 1} is full! Book your spot in Van ${van} — just need ${need} more and it’s on`
  }
  return left != null && left <= 4 ? `Van ${van} is rolling! 🎉 Only ${spots(left)} left` : `Van ${van} is rolling! 🎉`
}

// The 7 PM suggestion for a night (owner rules, 8 and 18 Dec 2026). The owner
// still decides (Founder Discretion replaces the strict minimum of 5).
export type VanAdviceKind = 'none' | 'under_min' | 'run' | 'bigger_vans' | 'owner_call'
export interface VanAdvice { kind: VanAdviceKind; text: string; plan?: { vanCount: number; bigVans: number; seats: number } }

const vansWord = (k: number) => `${k} van${k === 1 ? '' : 's'}`

export function vanAdvice(s: VanStatus): VanAdvice {
  const total = sum(s.vans.map((v) => v.guests)) + s.over
  const n = s.vanCount
  const seats = sum(s.vans.map((v) => v.seats))
  const bigNote = (k: number) => (k ? ` (${k === n ? (k === 1 ? 'bigger van, 12 seats' : 'all bigger, 12 seats') : `${k} bigger, 12 seats`})` : '')
  if (total === 0) return { kind: 'none', text: 'No guests yet.' }
  if (total < VAN_MIN[1]) return { kind: 'under_min', text: `${total} guest${total === 1 ? '' : 's'} (under ${VAN_MIN[1]}): your call — run it, or send everyone their options.` }
  const plan = biggerVansPlan(n, total)
  const biggerText = (p: NonNullable<typeof plan>) => p.vanCount === 1
    ? `${total} guests: one bigger van (12 seats) takes everyone, nobody moves. Sales stop at ${p.seats}.`
    : `${total} guests: drop Van ${n} and run ${vansWord(p.vanCount)}${p.bigVans ? `, ${p.bigVans} of them bigger (12 seats)` : ''} — everyone fits. Sales stop at ${p.seats}.`
  if (n === 1) {
    if (total <= seats) return { kind: 'run', text: `${total} guests: run 1 van${bigNote(s.bigVans)}.` }
    if (total <= BIG_VAN_SEATS && plan) return { kind: 'bigger_vans', text: biggerText(plan), plan }
    return { kind: 'owner_call', text: `${total} guests for ${seats} seats in 1 van: your call — add Van 2, or send some guests their options.` }
  }
  const nv = s.newest!
  if (nv.state === 'running') return { kind: 'run', text: `${total} guests: run ${vansWord(n)}${bigNote(s.bigVans)}.` }
  if (nv.state === 'open' && nv.ok) return { kind: 'run', text: `Van ${n} has ${nv.guests} (needs ${nv.min}): run ${vansWord(n)}.` }
  if (nv.guests === 0 && s.over === 0) return { kind: 'run', text: `${total} guests: run ${vansWord(n - 1)}. Van ${n} has nobody${nv.state === 'closed' ? ' (sales closed)' : ' yet — remove it or close its sales'}.` }
  // The newest van is short: fit its guests into the vans before it.
  if (plan) return { kind: 'bigger_vans', text: `Van ${n} has ${nv.guests} (needs ${nv.min}). ${biggerText(plan)}`, plan }
  return { kind: 'owner_call', text: `${total} guests, Van ${n} has ${nv.guests} (needs ${nv.min}): your call — run Van ${n} anyway, or send Van ${n} guests their options.` }
}
