// A night's hosts, one per van: Van 1 is host_assigned, Van 2 host_assigned_2,
// Van 3–5 extra_hosts[0..2] (owner, 18 Dec 2026: up to 5 vans).
export interface NightHostCols { host_assigned?: string | null; host_assigned_2?: string | null; extra_hosts?: (string | null)[] | null }

export function vanHost(n: NightHostCols, van: number): string | null {
  if (van === 1) return n.host_assigned?.trim() || null
  if (van === 2) return n.host_assigned_2?.trim() || null
  return n.extra_hosts?.[van - 3]?.trim() || null
}

/** Every distinct host on the night, Van 1 first. */
export function nightHosts(n: NightHostCols): string[] {
  const all = [n.host_assigned, n.host_assigned_2, ...(n.extra_hosts ?? [])].map((h) => h?.trim()).filter(Boolean) as string[]
  return Array.from(new Set(all))
}

export const hostLabel = (n: NightHostCols) => nightHosts(n).join(' & ') || null
