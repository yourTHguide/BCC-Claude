'use client'

import { useCallback, useEffect, useState } from 'react'

// Owner van controls inside a night's panel (Phase 3D): van setting, who is in
// which van (groups kept together, booking order), van 1 / van 2 status
// against their minimums (5 / 4), and Run / Close / Reopen van 2.
// "Not enough guests" options: one click emails website guests (whole night
// or van 2) a personal link to choose refund / new date / credit; each choice
// is approved here with one click. OTA guests are listed to handle on the platform.

const pill = (active: boolean) => ({
  height: '34px', padding: '0 12px', borderRadius: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter, sans-serif',
  border: `1px solid ${active ? '#EA003A' : 'rgba(255,255,255,0.15)'}`, background: active ? 'rgba(234,0,58,0.18)' : 'transparent', color: '#fff',
})

export default function VanPanel({ eventId }: { eventId: string }) {
  const [d, setD] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [ota, setOta] = useState<any[]>([])
  const [hostNames, setHostNames] = useState<string[]>([])
  // "Propose one new night to everyone" (night or van 2).
  const [propOpen, setPropOpen] = useState(false)
  const [propDate, setPropDate] = useState('')
  const [propEvents, setPropEvents] = useState<any[] | null>(null)
  const [propEventId, setPropEventId] = useState('')
  const [propMsg, setPropMsg] = useState('')
  async function pickPropDate(date: string) {
    setPropDate(date); setPropEventId(''); setPropEvents(null)
    if (!date) return
    const r = await fetch(`/api/admin/dashboard/events?start=${date}&end=${date}`).catch(() => null)
    const evs = ((r ? await r.json().catch(() => ({})) : {}).events ?? []).filter((e: any) => e.id !== eventId)
    setPropEvents(evs)
    if (evs.length) setPropEventId(evs[0].id)
  }
  useEffect(() => {
    fetch('/api/admin/hosts').then((r) => (r.ok ? r.json() : null)).then((j) => {
      const names = (j?.hosts ?? []).map((h: any) => (h.displayName ?? '').trim()).filter(Boolean)
      setHostNames(Array.from(new Set(['Guide', 'Ice', 'Boom', 'JJ', ...names])))
    }).catch(() => {})
  }, [])
  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/vans/${eventId}`, { cache: 'no-store' }).catch(() => null)
    if (res?.ok) setD(await res.json())
  }, [eventId])
  useEffect(() => { load() }, [load])

  async function post(body: object, confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return
    setBusy(true); setError('')
    const res = await fetch(`/api/admin/vans/${eventId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
    const json = res ? await res.json().catch(() => ({})) : { error: 'Connection problem' }
    setBusy(false)
    if (!res?.ok) setError(json.error || 'Could not save.')
    else if (json.sent && (body as any).action === 'propose_all') {
      setNote(`New date emailed to ${json.sent.length} guest(s)${json.failed?.length ? `. Not emailed: ${json.failed.join(', ')} — use Copy link / WhatsApp below` : ''}${json.skipped?.length ? `. Skipped: ${json.skipped.join(', ')}` : ''}.`)
      setOta(json.ota ?? [])
      setPropOpen(false)
    }
    else if (json.sent) {
      setNote(`Options emailed to ${json.sent.length} guest(s)${json.failed?.length ? `. Not emailed: ${json.failed.join(', ')} — use Copy link / WhatsApp below` : ''}${json.skipped?.length ? `. ${json.skipped.length} already had them` : ''}.`)
      setOta(json.ota ?? [])
    }
    load()
  }

  // Show the box straight away so the panel doesn't jump when the data arrives.
  if (!d) return (
    <div style={{ marginBottom: '16px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '10px', padding: '12px' }}>
      <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.45)' }}>VANS</div>
      <div style={{ fontSize: '13px', color: 'rgba(255,255,255,0.4)', marginTop: '8px' }}>Loading…</div>
    </div>
  )
  const s = d.status
  const list = (ps: any[]) => ps.map((p: any) => `${p.name}${p.quantity > 1 ? ` (${p.quantity})` : ''}`).join(', ') || '—'
  return (
    <div style={{ marginBottom: '16px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '10px', padding: '12px' }}>
      <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.45)', marginBottom: '8px' }}>VANS</div>
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        <button disabled={busy} style={pill(d.vanCount === 1)} onClick={() => post({ action: 'set_vans', count: 1 })}>1 van (10)</button>
        <button disabled={busy} style={pill(d.vanCount === 2)} onClick={() => post({ action: 'set_vans', count: 2 })}>2 vans (20)</button>
      </div>
      <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.5)', margin: '6px 0 0' }}>{d.taken} guest(s) booked · {d.capacity ?? '∞'} seats</p>

      {s && (
        <div style={{ marginTop: '10px', fontSize: '13px', display: 'grid', gap: '8px' }}>
          <div>
            <b>🚐 Van 1: {s.van1.guests}/{s.van1.seats ?? 10}</b>{s.van1.seats === 12 ? ' (bigger van)' : ''}{' '}
            <span style={{ color: s.van1.ok ? '#6EE7B7' : '#FCD34D' }}>{s.van1.ok ? '✓ runs' : `needs ${s.van1.min} to run`}</span>
            <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.55)' }}>{list(d.split.van1)}</div>
          </div>
          {s.van2 && (
            <div>
              <b>🚐 Van 2: {s.van2.guests}/10</b>{' '}
              <span style={{ color: s.van2.state === 'running' ? '#6EE7B7' : s.van2.state === 'closed' ? 'rgba(255,255,255,0.5)' : s.van2.ok ? '#93C5FD' : '#FCD34D' }}>
                {s.van2.state === 'running' ? '✓ running' : s.van2.state === 'closed' ? 'closed (no more sales)' : s.van2.ok ? 'enough guests — confirm it runs' : `needs ${s.van2.min} to run`}
              </span>
              <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.55)' }}>{list(d.split.van2)}</div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px', fontSize: '12px', color: 'rgba(255,255,255,0.7)' }}>
                Van 2 host
                <select value={d.host2 ?? ''} disabled={busy} onChange={(e) => post({ action: 'set_host2', name: e.target.value || null })}
                  style={{ height: '32px', borderRadius: '8px', padding: '0 8px', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.15)', color: '#fff', fontSize: '13px' }}>
                  <option value="">Choose…</option>
                  {Array.from(new Set([...hostNames, ...(d.host2 ? [d.host2] : [])])).filter((h) => h !== d.host).map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </label>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                {s.van2.state !== 'running' && <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'van2', state: 'running' }, 'Run Van 2 tonight?')}>✓ Run van 2</button>}
                {s.van2.state !== 'closed' && <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'van2', state: 'closed' }, 'Close Van 2? Sales stop; guests already in Van 2 stay booked until you send them options.')}>Close van 2</button>}
                {s.van2.state !== 'open' && <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'van2', state: 'open' })}>Reopen sales</button>}
              </div>
            </div>
          )}
          {d.split.over.length > 0 && <div style={{ color: '#FCA5A5' }}>⚠ Over capacity: {list(d.split.over)} — check OTA limits in Bókun.</div>}
          {d.advice && d.advice.kind !== 'none' && (
            <div style={{ fontSize: '12px', padding: '8px 10px', borderRadius: '8px', background: d.advice.kind === 'run_one' || d.advice.kind === 'run_two' ? 'rgba(52,211,153,0.10)' : 'rgba(252,211,77,0.10)', color: d.advice.kind === 'run_one' || d.advice.kind === 'run_two' ? '#6EE7B7' : '#FDE68A' }}>
              <b>7 PM suggestion:</b> {d.advice.text}
              {d.advice.kind === 'bigger_van' && (
                <div style={{ marginTop: '6px' }}>
                  <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'bigger_van' }, 'Run one bigger van (12 seats)? Van 2 closes and sales stop at 12. Book the bigger van with the driver.')}>Run with one bigger van</button>
                </div>
              )}
            </div>
          )}
          {s.needsDecision && <div style={{ fontSize: '12px', color: '#FCD34D' }}>Decision needed by 7 PM{s.van2 && s.van2.guests > 0 && s.van2.state === 'open' ? ' (final van 2 reminder at 8 PM)' : ''}.</div>}
        </div>
      )}
      {d.taken > 0 && (
        <div style={{ marginTop: '12px', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '10px' }}>
          <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.45)', marginBottom: '6px' }}>NOT ENOUGH GUESTS?</div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'send_options', reason: 'night_short' }, 'The night won’t run. Email every website guest a choice of full refund, new date or credit?')}>Night won’t run → send options</button>
            {s?.van2 && s.van2.guests > 0 && <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'send_options', reason: 'van2_short' }, 'Van 2 won’t run. Close van 2 and email its website guests a choice of full refund, new date or credit?')}>Van 2 won’t run → send options</button>}
            <button disabled={busy} style={pill(propOpen)} onClick={() => setPropOpen((o) => !o)}>Propose a new date to everyone</button>
          </div>
          {propOpen && (
            <div style={{ marginTop: '8px', padding: '10px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', display: 'grid', gap: '8px' }}>
              <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.65)' }}>Every website guest gets one email: <b>accept this night</b> (moved at once), <b>keep it as credit</b>, or <b>full refund</b> (you approve). No answer in 48 h → credit.</div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                <input type="date" value={propDate} onChange={(e) => pickPropDate(e.target.value)} style={{ height: '34px', borderRadius: '8px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#fff', padding: '0 8px', fontFamily: 'Inter, sans-serif', minWidth: 0, maxWidth: '100%' }} />
                {propEvents && propEvents.length > 0 && (
                  <select value={propEventId} onChange={(e) => setPropEventId(e.target.value)} style={{ height: '34px', borderRadius: '8px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#fff', padding: '0 8px', fontFamily: 'Inter, sans-serif', maxWidth: '100%' }}>
                    {propEvents.map((ev: any) => <option key={ev.id} value={ev.id}>{ev.night_name}{ev.is_open ? '' : ' (off)'}</option>)}
                  </select>
                )}
              </div>
              {propDate && propEvents && propEvents.length === 0 && <div style={{ fontSize: '12px', color: '#FCD34D' }}>No night on that date — add it in the calendar first.</div>}
              <textarea rows={2} value={propMsg} onChange={(e) => setPropMsg(e.target.value)} maxLength={1000} placeholder="Message to guests (optional) — e.g. why we need to move"
                style={{ borderRadius: '8px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: '#fff', padding: '8px', fontFamily: 'Inter, sans-serif', fontSize: '13px' }} />
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <button disabled={busy || !propEventId} style={pill(true)} onClick={() => post({ action: 'propose_all', scope: 'night', targetEventId: propEventId, message: propMsg || null }, `Email every website guest on this night the new date ${propDate}?`)}>Send to whole night</button>
                {s?.van2 && s.van2.guests > 0 && <button disabled={busy || !propEventId} style={pill(false)} onClick={() => post({ action: 'propose_all', scope: 'van2', targetEventId: propEventId, message: propMsg || null }, `Van 2 won’t run. Close van 2 and email its website guests the new date ${propDate}?`)}>Send to van 2 only</button>}
              </div>
            </div>
          )}
          {note && <p style={{ fontSize: '12px', color: '#6EE7B7', margin: '6px 0 0' }}>{note}</p>}
          {ota.length > 0 && (
            <p style={{ fontSize: '12px', color: '#FCD34D', margin: '4px 0 0' }}>
              Handle on the platform (OTA) — tap a guest to refund, move or write the platform message:{' '}
              {ota.map((o: any, i: number) => (
                <span key={o.id}>{i ? ', ' : ''}<a href={`/dashboard/booking/ota_bookings/${o.id}`} style={{ color: '#FCD34D', textDecoration: 'underline' }}>{o.name} ({o.source}, {o.quantity})</a></span>
              ))}
            </p>
          )}
          {(d.options ?? []).length > 0 && (
            <div style={{ marginTop: '8px', display: 'grid', gap: '6px' }}>
              {d.options.map((o: any) => (
                <div key={o.id} style={{ fontSize: '12px', background: 'rgba(255,255,255,0.03)', borderRadius: '8px', padding: '8px' }}>
                  <b>{o.guestName}</b> · {o.quantity} · ฿{Math.round(o.totalPaid).toLocaleString()} · <span style={{ color: 'rgba(255,255,255,0.55)' }}>{o.reason === 'van2_short' ? 'van 2' : o.reason === 'date_proposal' ? `new date${o.proposed ? ` ${o.proposed.event_date}` : ''}` : 'night'}</span>
                  <div style={{ marginTop: '2px', color: o.status === 'resolved' ? '#6EE7B7' : o.choice ? '#93C5FD' : 'rgba(255,255,255,0.55)' }}>
                    {o.status === 'resolved' ? `✓ ${o.resolution}${o.credit ? ` · credit ${o.credit.status === 'active' ? `฿${(o.credit.amount - o.credit.used_amount).toLocaleString()} left` : o.credit.status}` : ''}` : o.choice === 'refund' ? 'Chose: full refund' : o.choice === 'accept' ? 'Accepted the new date' : o.choice === 'move' ? `Chose: move${o.preferred ? ` → ${o.preferred.event_date} ${o.preferred.night_name}` : o.preferred_date ? ` → ${o.preferred_date} (no night yet — created OFF on approval)` : ''}${o.preference_note ? ` · “${o.preference_note}”` : ''}` : o.choice === 'credit' ? 'Chose: credit' : `Waiting for their choice${o.reminder_sent_at ? ' (reminded)' : ''} · credit after 48 h`}
                  </div>
                  {o.credit?.status === 'active' && o.credit.amount - o.credit.used_amount > 0 && (
                    <button disabled={busy} style={{ ...pill(false), marginTop: '6px' }} onClick={async () => {
                      if (!confirm(`Refund ฿${(o.credit.amount - o.credit.used_amount).toLocaleString()} credit to ${o.guestName}'s card?`)) return
                      setBusy(true)
                      const res = await fetch('/api/admin/credits', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ creditId: o.credit.id }) }).catch(() => null)
                      const j = res ? await res.json().catch(() => ({})) : { error: 'Connection problem' }
                      setBusy(false)
                      if (!res?.ok) setError(j.error || 'Refund failed.')
                      else setNote(`Refunded ฿${j.amount.toLocaleString()} to ${o.guestName}.`)
                      load()
                    }}>Refund credit</button>
                  )}
                  {o.status !== 'resolved' && o.status !== 'cancelled' && (
                    <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
                      <button type="button" onClick={() => { navigator.clipboard?.writeText(o.link); setNote(`Link for ${o.guestName} copied.`) }} style={{ background: 'none', border: 'none', color: '#fff', textDecoration: 'underline', cursor: 'pointer', padding: 0, fontSize: '12px' }}>Copy link</button>
                      {o.phone && <a href={`https://wa.me/${String(o.phone).replace(/\D/g, '')}?text=${encodeURIComponent(`Hi ${String(o.guestName).split(' ')[0]}, sorry — your Bangkok Club Crawl night can’t run as booked. Please choose a full refund, a new date or credit here: ${o.link}`)}`} target="_blank" rel="noopener noreferrer" style={{ color: '#25D366', fontSize: '12px' }}>WhatsApp</a>}
                    </div>
                  )}
                  {o.status !== 'resolved' && o.status !== 'cancelled' && (
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                      {o.choice === 'refund' && <button disabled={busy} style={pill(true)} onClick={() => post({ action: 'resolve', optionId: o.id, resolution: 'refunded' }, `Refund ฿${Math.round(o.totalPaid).toLocaleString()} to ${o.guestName} via Stripe?`)}>Approve refund</button>}
                      {o.choice === 'move' && (o.preferred || o.preferred_date) && <button disabled={busy} style={pill(true)} onClick={() => post({ action: 'resolve', optionId: o.id, resolution: 'moved' }, `Move ${o.guestName} to ${o.preferred?.event_date ?? o.preferred_date}?`)}>Approve move</button>}
                      {o.choice === 'credit' && <button disabled={busy} style={pill(true)} onClick={() => post({ action: 'resolve', optionId: o.id, resolution: 'credited' }, `Keep ฿${Math.round(o.totalPaid).toLocaleString()} as credit for ${o.guestName}?`)}>Approve credit</button>}
                      {o.choice === 'move' && !o.preferred && !o.preferred_date && <span style={{ color: 'rgba(255,255,255,0.6)' }}>No date picked — move them with Reschedule, or:</span>}
                      {o.choice !== 'refund' && <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'resolve', optionId: o.id, resolution: 'refunded' }, `Refund ${o.guestName} instead?`)}>Refund</button>}
                      {o.choice !== 'credit' && <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'resolve', optionId: o.id, resolution: 'credited' }, `Keep as credit for ${o.guestName} instead?`)}>Credit</button>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {error && <p role="alert" style={{ color: '#FCA5A5', fontSize: '12px', margin: '8px 0 0' }}>{error}</p>}
    </div>
  )
}
