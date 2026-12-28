'use client'

import { useCallback, useEffect, useState } from 'react'
import type { Answer } from '@/lib/nightAnswerFlags'
import { shortDate } from '@/lib/nightAnswerFlags'

// Pieces of the calendar night panel (Plan, Bookings and Review tabs).

const card: React.CSSProperties = { background:'rgba(255,255,255,0.04)', border:'1px solid rgba(255,255,255,0.08)', borderRadius:'12px', padding:'14px', marginBottom:'12px' }
const label: React.CSSProperties = { fontWeight:600, fontSize:'11px', letterSpacing:'0.08em', color:'rgba(255,255,255,0.6)', margin:0 }
const pill = (primary?: boolean): React.CSSProperties => ({ height:'32px', padding:'0 12px', borderRadius:'8px', fontSize:'12px', fontWeight:600, cursor:'pointer', fontFamily:'Inter, sans-serif', color:'#fff', border:`1px solid ${primary ? '#22c55e' : 'rgba(255,255,255,0.18)'}`, background: primary ? 'rgba(34,197,94,0.15)' : 'transparent', textDecoration:'none', display:'inline-flex', alignItems:'center' })
const baht = (n: number) => `฿${Math.round(n ?? 0).toLocaleString()}`

export const TONE: Record<string, { bg: string; fg: string }> = {
  grey: { bg:'rgba(255,255,255,0.08)', fg:'rgba(255,255,255,0.78)' },
  orange: { bg:'rgba(251,146,60,0.18)', fg:'#FDBA74' },
  green: { bg:'rgba(34,197,94,0.14)', fg:'#4ade80' },
  blue: { bg:'rgba(147,197,253,0.14)', fg:'#93C5FD' },
  red: { bg:'rgba(234,0,58,0.16)', fg:'#FDA4AF' },
}

export function Chip({ text, tone }: { text: string; tone: keyof typeof TONE }) {
  const t = TONE[tone] ?? TONE.grey
  return <span style={{ display:'inline-block', padding:'2px 8px', borderRadius:'999px', fontSize:'11px', fontWeight:600, background:t.bg, color:t.fg }}>{text}</span>
}

function ago(iso: string | null): string {
  if (!iso) return ''
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000))
  if (m < 60) return `${m || 1} min ago`
  const h = Math.round(m / 60)
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`
}

// ── Plan tab: guest answers to change links, never hidden ──
export function AnswersCard({ eventId, answers, onChanged }: { eventId: string; answers: Answer[]; onChanged: () => void }) {
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  if (!answers.length) return null
  const toApprove = answers.filter(a => a.state === 'chosen').length

  async function resolve(a: Answer, resolution: 'refunded' | 'moved' | 'credited', ask: string) {
    if (!confirm(ask)) return
    setBusy(a.optionId); setErr('')
    const r = await fetch(`/api/admin/vans/${eventId}`, { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ action:'resolve', optionId: a.optionId, resolution }) }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : { error: 'Connection problem.' }
    setBusy('')
    if (!r?.ok) setErr(j.error || 'Could not save.')
    onChanged()
  }

  return (
    <div id="guest-answers" style={{ ...card, background:'rgba(251,146,60,0.07)', border:'1px solid rgba(251,146,60,0.38)' }}>
      <p style={{ ...label, color:'#FDBA74', marginBottom:'6px' }}>GUEST ANSWERS · {toApprove ? `${toApprove} TO APPROVE` : `${answers.length}`}</p>
      {answers.map(a => {
        const off = busy === a.optionId
        const name = `${a.guestName} (${a.quantity})`
        return (
          <div key={a.optionId} style={{ padding:'8px 0', borderTop:'1px solid rgba(255,255,255,0.06)', display:'grid', gap:'6px' }}>
            <div style={{ display:'flex', justifyContent:'space-between', gap:'8px', fontSize:'13px' }}>
              <b style={{ color:'#fff' }}>{a.guestName} · {a.quantity} guest{a.quantity === 1 ? '' : 's'}</b>
              <span style={{ fontSize:'12px', color:'rgba(255,255,255,0.5)', whiteSpace:'nowrap' }}>{ago(a.resolvedAt ?? a.chosenAt ?? a.sentAt)}</span>
            </div>
            <div><Chip text={a.flag} tone={a.tone} /></div>
            {a.note && <p style={{ margin:0, fontSize:'12px', color:'rgba(255,255,255,0.7)' }}>“{a.note}”</p>}
            {a.state === 'chosen' && (
              <div style={{ display:'flex', gap:'6px', flexWrap:'wrap' }}>
                {a.choice === 'refund' && <button disabled={off} style={pill(true)} onClick={() => resolve(a, 'refunded', `Refund ${baht(a.totalPaid)} to ${name} via Stripe?`)}>Approve refund</button>}
                {a.choice === 'move' && a.wantedDate && <button disabled={off} style={pill(true)} onClick={() => resolve(a, 'moved', `Move ${name} to ${shortDate(a.wantedDate)}? If that night costs more, they’re emailed a link to pay the difference first.`)}>Approve move</button>}
                {a.choice === 'credit' && <button disabled={off} style={pill(true)} onClick={() => resolve(a, 'credited', `Keep ${baht(a.totalPaid)} as credit for ${name}?`)}>Approve credit</button>}
                {a.choice !== 'credit' && <button disabled={off} style={pill()} onClick={() => resolve(a, 'credited', `Keep ${baht(a.totalPaid)} as credit for ${name} instead?`)}>Credit instead</button>}
                {a.choice !== 'refund' && <button disabled={off} style={pill()} onClick={() => resolve(a, 'refunded', `Refund ${baht(a.totalPaid)} to ${name} instead?`)}>Refund instead</button>}
              </div>
            )}
            {a.state === 'waiting' && (
              <div style={{ display:'flex', gap:'6px', flexWrap:'wrap' }}>
                <button style={pill()} onClick={() => navigator.clipboard?.writeText(a.link)}>Copy link</button>
                {a.phone && <a style={pill()} target="_blank" rel="noreferrer" href={`https://wa.me/${a.phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(`Hi ${a.guestName}, here's the link to choose what happens with your booking: ${a.link}`)}`}>WhatsApp</a>}
              </div>
            )}
          </div>
        )
      })}
      {err && <p style={{ margin:'6px 0 0', fontSize:'12px', color:'#FDA4AF' }}>{err}</p>}
    </div>
  )
}

// ── Bookings tab: attendance from the host's check-in ──
export function attendanceOf(b: { attendance_status?: string | null; quantity: number }, here: number): { text: string; tone: keyof typeof TONE } {
  if (b.attendance_status === 'no_show') return { text: 'No-show', tone: 'red' }
  if (here > 0 || b.attendance_status === 'checked_in') return { text: `✓ Checked in ${here || b.quantity}/${b.quantity}`, tone: 'green' }
  return { text: 'Expected', tone: 'blue' }
}

// ── Review tab ──
export interface ReviewData {
  reports: any[]; expenses: any[]; waitingFor: string[]; canWaive: string[]
  headcount: { total: number; checkedIn: number }; night: { hosts: string[] }
}

export function useReview(eventId: string, enabled: boolean) {
  const [data, setData] = useState<ReviewData | null>(null)
  const load = useCallback(async () => {
    if (!enabled) { setData(null); return }
    const r = await fetch(`/api/admin/host-reports/${eventId}`, { cache:'no-store' }).catch(() => null)
    setData(r?.ok ? await r.json().catch(() => null) : null)
  }, [eventId, enabled])
  useEffect(() => { load() }, [load])
  return { data, reload: load }
}

// Every host on the night has a submitted (or waived) report.
export const reportsIn = (d: ReviewData | null) => !!d && d.night.hosts.length > 0 && d.canWaive.length === 0

export function ReviewTab({ eventId, data, reload, money, reviewed, onReviewed, noShows }: {
  eventId: string; data: ReviewData; reload: () => void; reviewed: boolean; onReviewed: (on: boolean) => void
  money: { web: number; webGuests: number; ota: number; otaGuests: number; vans: number | null; hostFee: number | null; hostPaid: boolean; otherExp: number; profit: number; cameGuests: number }
  noShows: string[]
}) {
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  async function act(body: object, key: string) {
    setBusy(key); setErr('')
    const r = await fetch(`/api/admin/host-reports/${eventId}`, { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify(body) }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : { error: 'Connection problem.' }
    setBusy('')
    if (!r?.ok) setErr(j.error || 'Could not save.')
    reload()
  }
  const pending = data.expenses.filter(e => e.status === 'pending')
  const warnings = [
    money.vans == null && 'No van cost entered',
    !money.hostPaid && 'Host not paid yet',
    pending.length > 0 && `${pending.length} host expense${pending.length === 1 ? '' : 's'} to approve`,
  ].filter(Boolean) as string[]
  const row = (k: string, v: string, o: { b?: boolean; c?: string; line?: boolean } = {}) => (
    <div key={k} style={{ display:'flex', justifyContent:'space-between', fontSize:'13px', fontWeight: o.b ? 700 : 400, color: o.c ?? '#fff', borderTop: o.line ? '1px solid rgba(255,255,255,0.12)' : 0, paddingTop: o.line ? '6px' : 0 }}><span>{k}</span><span>{v}</span></div>
  )
  return (
    <>
      <div style={card}>
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'8px' }}>
          <p style={label}>HOST REPORT{data.reports.length === 1 ? '' : 'S'}</p>
          <a href={`/dashboard/reports/${eventId}`} style={{ fontSize:'12px', color:'rgba(255,255,255,0.75)' }}>Full report →</a>
        </div>
        <p style={{ margin:'0 0 6px', fontSize:'13px' }}><b>{data.headcount.checkedIn} of {data.headcount.total}</b> showed up{noShows.length ? ` · no-shows: ${noShows.join(', ')}` : ''}</p>
        {data.reports.map(r => (
          <div key={r.id} style={{ padding:'8px 0', borderTop:'1px solid rgba(255,255,255,0.06)', fontSize:'13px', display:'grid', gap:'4px' }}>
            <div><b>{r.hostName}</b> <span style={{ color:'rgba(255,255,255,0.55)' }}>· {r.waived ? 'report waived' : `submitted ${r.submittedAt ? new Date(r.submittedAt).toLocaleString('en-GB', { day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' }) : ''}`}</span></div>
            {r.vibe && <div style={{ color:'rgba(255,255,255,0.8)' }}>Vibe: {r.vibe}</div>}
            {(r.venues ?? []).filter((v: any) => v.comment).map((v: any, i: number) => <div key={i} style={{ color:'rgba(255,255,255,0.75)' }}>{v.venue}: {v.comment}</div>)}
            {(r.incidents ?? []).length
              ? (r.incidents as any[]).map((i, n) => <div key={n} style={{ color:'#FDA4AF' }}>⚠ {i.what}{i.action ? ` → ${i.action}` : ''}</div>)
              : !r.waived && <div style={{ color:'#6EE7B7' }}>No incidents</div>}
          </div>
        ))}
      </div>

      <div style={card}>
        <p style={{ ...label, marginBottom:'6px' }}>HOST EXPENSES · {pending.length ? `${pending.length} TO APPROVE` : data.expenses.length ? 'ALL REVIEWED' : 'NONE'}</p>
        {data.expenses.map(e => (
          <div key={e.id} style={{ display:'grid', gridTemplateColumns:'minmax(0,1fr) auto', gap:'8px', alignItems:'center', padding:'8px 0', borderTop:'1px solid rgba(255,255,255,0.06)', fontSize:'13px' }}>
            <div>{e.category}{e.note ? ` · ${e.note}` : ''} <b>{baht(e.amount)}</b><div style={{ fontSize:'12px', color:'rgba(255,255,255,0.55)' }}>{e.hostName}{e.receipts ? ` · ${e.receipts} receipt${e.receipts === 1 ? '' : 's'}` : ' · no receipt'}</div></div>
            {e.status === 'pending'
              ? <div style={{ display:'flex', gap:'6px' }}>
                  <button disabled={!!busy} style={pill(true)} onClick={() => act({ action:'approve_expense', id: e.id }, e.id)}>Approve</button>
                  <button disabled={!!busy} style={pill()} onClick={() => { const note = prompt('Why is it rejected? (optional)'); if (note !== null) act({ action:'reject_expense', id: e.id, note }, e.id) }}>Reject</button>
                </div>
              : <span style={{ fontSize:'12px', color: e.status === 'approved' ? '#6EE7B7' : '#FDA4AF' }}>{e.status === 'approved' ? '✓ Approved' : 'Rejected'}</span>}
          </div>
        ))}
        {err && <p style={{ margin:'6px 0 0', fontSize:'12px', color:'#FDA4AF' }}>{err}</p>}
      </div>

      <div style={card}>
        <p style={{ ...label, marginBottom:'8px' }}>MONEY CHECK</p>
        <div style={{ display:'grid', gap:'5px' }}>
          {row(`Website · ${money.webGuests} guest${money.webGuests === 1 ? '' : 's'}`, baht(money.web))}
          {row(`OTA / direct · ${money.otaGuests} guest${money.otaGuests === 1 ? '' : 's'}`, baht(money.ota))}
          {row('Money in', baht(money.web + money.ota), { b: true, line: true })}
          {row('Vans', money.vans == null ? '—' : baht(money.vans), money.vans == null ? { c:'#FCD34D' } : {})}
          {row(`Host fee${money.hostPaid ? ' (paid)' : ''}`, money.hostFee == null ? '—' : baht(money.hostFee), money.hostFee == null ? { c:'#FCD34D' } : {})}
          {row('Other expenses', baht(money.otherExp))}
          {row('Profit', baht(money.profit), { b: true, c: money.profit >= 0 ? '#6EE7B7' : '#FCA5A5', line: true })}
          {money.cameGuests > 0 && row('Per guest who came', baht(money.profit / money.cameGuests), { c:'rgba(255,255,255,0.7)' })}
        </div>
        {warnings.length > 0 && <p style={{ margin:'10px 0 0', padding:'8px 10px', borderRadius:'8px', background:'rgba(252,211,77,0.1)', color:'#FDE68A', fontSize:'12px' }}>⚠ {warnings.join(' · ')}</p>}
        <p style={{ margin:'8px 0 0', fontSize:'12px', color:'rgba(255,255,255,0.5)' }}>Add or fix costs in the Money tab.</p>
      </div>

      <button type="button" onClick={() => onReviewed(!reviewed)}
        style={{ width:'100%', height:'44px', borderRadius:'10px', border:0, cursor:'pointer', fontFamily:'Inter, sans-serif', fontSize:'14px', fontWeight:600, color:'#fff', background: reviewed ? 'rgba(34,197,94,0.3)' : '#EA003A' }}>
        {reviewed ? '✓ Reviewed · undo' : 'Mark night reviewed'}
      </button>
    </>
  )
}
