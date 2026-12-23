import type { SupabaseClient } from '@supabase/supabase-js'
import { nightHosts } from '@/lib/nightHosts'

// A night becomes Completed by itself once every host on it has a submitted
// (or waived) report. Only from Pending / Pre-confirmation / Confirmed:
// a cancelled, completed or reviewed night is left alone. Never throws.
const OPEN = ['Pending', 'Pre-confirmation', 'Operation Confirmed']

export async function completeIfReportsIn(db: SupabaseClient, eventId: string): Promise<boolean> {
  try {
    const [{ data: ev }, { data: reps }] = await Promise.all([
      db.from('event_dates').select('id, operation_verdict, host_assigned, host_assigned_2, extra_hosts').eq('id', eventId).maybeSingle(),
      db.from('host_reports').select('host_name, status').eq('event_id', eventId),
    ])
    const e = ev as any
    if (!e || !OPEN.includes(e.operation_verdict ?? 'Pending')) return false
    const hosts = nightHosts(e)
    const done = new Set(((reps ?? []) as any[]).filter((r) => r.status === 'submitted').map((r) => r.host_name))
    if (!hosts.length || !hosts.every((h) => done.has(h))) return false
    const { data } = await db.from('event_dates').update({ operation_verdict: 'Completed' }).eq('id', eventId).in('operation_verdict', OPEN).select('id')
    return !!data?.length
  } catch {
    return false
  }
}
