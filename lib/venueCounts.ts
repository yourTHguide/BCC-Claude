// Guests at each venue: the one number we settle with the venue.
//
// Owner rule (27 Dec 2026): every host counts the WHOLE group still together
// at each venue, not just their own van. So two hosts' counts are two readings
// of the same group and are never added together.
//   - all hosts gave the same number → that is the number
//   - hosts gave different numbers   → no number until the owner picks one
//   - the owner's own number (venue_settled) always wins
export type VenueCountState = 'none' | 'agreed' | 'differs' | 'owner'

export function settleVenue(hostCounts: number[], ownerCount?: number | null): { guests: number | null; state: VenueCountState } {
  if (ownerCount != null) return { guests: ownerCount, state: 'owner' }
  if (!hostCounts.length) return { guests: null, state: 'none' }
  return new Set(hostCounts).size === 1 ? { guests: hostCounts[0], state: 'agreed' } : { guests: null, state: 'differs' }
}

// Venue slots of one night where the hosts disagree and the owner hasn't picked.
export function venuesToPick(counts: { venue_key: string; venue: string; guests: number }[], settled: { venue_key: string; guests: number }[]): string[] {
  return Array.from(new Set(counts.map((c) => c.venue_key))).sort().filter((k) =>
    settleVenue(counts.filter((c) => c.venue_key === k).map((c) => c.guests), settled.find((s) => s.venue_key === k)?.guests).state === 'differs',
  ).map((k) => counts.find((c) => c.venue_key === k)!.venue)
}
