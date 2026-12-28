'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'

// Owner van controls inside a night's panel (Phase 3D): van setting (1–5 vans,
// + Add van / − Remove van), who is in which van (groups kept together, booking
// order), each van's status against its minimum (Van 1: 5, others: 4), a host
// per van, Run / Close / Reopen the newest van, and "Use bigger vans".
// "Not enough guests" options: one click emails website guests (whole night
// or van 2) a personal link to choose refund / new date / credit; each choice
// is approved here with one click. OTA guests are listed to handle on the platform.

const pill = (active: boolean) => ({
  height: '34px', padding: '0 12px', borderRadius: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter, sans-serif',
  border: `1px solid ${active ? '#EA003A' : 'rgba(255,255,255,0.15)'}`, background: active ? 'rgba(234,0,58,0.18)' : 'transparent', color: '#fff',
})

function biggerConfirm(d: any): string {
  const p = d.advice.plan
  if (p.vanCount === 1) return `Run one bigger van (12 seats)?${d.vanCount >= 2 ? ` Van ${d.vanCount} closes and` : ''} Sales stop at ${p.seats}. Book the bigger van with the driver.`
  return `Drop Van ${d.vanCount} and run ${p.vanCount} vans${p.bigVans ? `, ${p.bigVans} of them bigger (12 seats)` : ''}? Its guests move into the other vans; sales stop at ${p.seats}. Book the bigger van${p.bigVans === 1 ? '' : 's'} with the driver.`
}

// compact (calendar night panel, Dec 2026): two cards. "Decide" holds the
// caller's verdict buttons plus the 7 PM suggestion; "Vans & hosts" is one
// line per van with its host. Guest names, the 1 / 2 van presets and the
// "not enough guests" tools sit behind Details.
interface Props {
  eventId: string
  compact?: boolean
  decision?: ReactNode
  mainHost?: string | null
  onMainHost?: (name: string) => void
  onChanged?: () => void
}

export default function VanPanel({ eventId, compact = false, decision, mainHost, onMainHost, onChanged }: Props) {
  const [details, setDetails] = useState(false)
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
    onChanged?.()
  }

  // Show the box straight away so the panel doesn't jump when the data arrives.
  if (!d && compact) return (
    <div style={{ marginBottom: '12px', background: 'rgba(252,211,77,0.06)', border: '1px solid rgba(252,211,77,0.30)', borderRadius: '12px', padding: '14px', display: 'grid', gap: '10px' }}>
      <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.08em', color: '#FDE68A' }}>DECIDE · DOES THE NIGHT RUN?</div>
      {decision}
      <div style={{ fontSize: '13px', color: 'rgba(255,255,255,0.4)' }}>Loading vans…</div>
    </div>
  )
  if (!d) return (
    <div style={{ marginBottom: '16px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '10px', padding: '12px' }}>
      <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.45)' }}>VANS</div>
      <div style={{ fontSize: '13px', color: 'rgba(255,255,255,0.4)', marginTop: '8px' }}>Loading…</div>
    </div>
  )
  const s = d.status
  const seatsAfterAdd = (s?.vans ?? []).reduce((t: number, v: any) => t + v.seats, 0) + 10
  const list = (ps: any[]) => ps.map((p: any) => `${p.name}${p.quantity > 1 ? ` (${p.quantity})` : ''}`).join(', ') || '—'
  const optionsSection = d.taken > 0 ? (
        <div style={{ marginTop: '12px', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '10px' }}>
          <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.45)', marginBottom: '6px' }}>NOT ENOUGH GUESTS?</div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'send_options', reason: 'night_short' }, 'The night won’t run. Email every website guest a choice of full refund, new date or credit?')}>Night won’t run → send options</button>
            {s?.newest && s.newest.guests > 0 && <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'send_options', reason: 'van2_short' }, `Van ${s.newest.n} won’t run. Close van ${s.newest.n} and email its website guests a choice of full refund, new date or credit?`)}>Van {s.newest.n} won’t run → send options</button>}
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
                {s?.newest && s.newest.guests > 0 && <button disabled={busy || !propEventId} style={pill(false)} onClick={() => post({ action: 'propose_all', scope: 'van2', targetEventId: propEventId, message: propMsg || null }, `Van ${s.newest.n} won’t run. Close van ${s.newest.n} and email its website guests the new date ${propDate}?`)}>Send to van {s.newest.n} only</button>}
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
                  <b>{o.guestName}</b> · {o.quantity} · ฿{Math.round(o.totalPaid).toLocaleString()} · <span style={{ color: 'rgba(255,255,255,0.55)' }}>{o.reason === 'van2_short' ? 'extra van' : o.reason === 'date_proposal' ? `new date${o.proposed ? ` ${o.proposed.event_date}` : ''}` : 'night'}</span>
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
                      {o.choice === 'move' && (o.preferred || o.preferred_date) && <button disabled={busy} style={pill(true)} onClick={() => post({ action: 'resolve', optionId: o.id, resolution: 'moved' }, `Move ${o.guestName} to ${o.preferred?.event_date ?? o.preferred_date}? If that night costs more, they’re emailed a link to pay the difference first.`)}>Approve move</button>}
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
        ) : null
  const adviceBox = d.advice && d.advice.kind !== 'none' ? (
            <div style={{ fontSize: '12px', padding: '8px 10px', borderRadius: '8px', background: d.advice.kind === 'run' ? 'rgba(52,211,153,0.10)' : 'rgba(252,211,77,0.10)', color: d.advice.kind === 'run' ? '#6EE7B7' : '#FDE68A' }}>
              <b>7 PM suggestion:</b> {d.advice.text}
              {d.advice.kind === 'bigger_vans' && d.advice.plan && (
                <div style={{ marginTop: '6px' }}>
                  <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'bigger_vans' }, biggerConfirm(d))}>
                    {d.advice.plan.vanCount === 1 ? 'Run with one bigger van' : 'Use bigger vans'}
                  </button>
                </div>
              )}
            </div>
            ) : null
  const hostSelect = (v: any) => {
    const current = v.n === 1 ? (mainHost ?? d.host ?? '') : (d.hosts?.[v.n - 1] ?? '')
    const others = new Set((d.hosts ?? []).filter((h: string | null, i: number) => h && i !== v.n - 1))
    const names = Array.from(new Set([...hostNames, ...(current ? [current] : [])])).filter((h) => h === current || !others.has(h))
    return (
      <select aria-label={`Van ${v.n} host`} value={current} disabled={busy || (v.n === 1 && !onMainHost)}
        onChange={(e) => { if (v.n === 1) { onMainHost?.(e.target.value); setTimeout(load, 400) } else post({ action: 'set_host', van: v.n, name: e.target.value || null }) }}
        style={{ height: '32px', minWidth: 0, width: '100%', borderRadius: '8px', padding: '0 6px', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.15)', color: '#fff', fontSize: '12px' }}>
        <option value="">{v.n === 1 ? 'Unassigned' : 'Choose…'}</option>
        {names.map((h) => <option key={h} value={h}>{h}</option>)}
      </select>
    )
  }
  const statusOf = (v: any) => {
    const isNewest = s.newest && v.n === s.newest.n
    if (v.n === 1) return { text: v.ok ? '✓ runs' : `needs ${v.min}`, color: v.ok ? '#6EE7B7' : '#FCD34D' }
    if (!isNewest) return { text: '✓ running', color: '#6EE7B7' }
    if (v.state === 'running') return { text: '✓ running', color: '#6EE7B7' }
    if (v.state === 'closed') return { text: 'closed', color: 'rgba(255,255,255,0.55)' }
    return v.ok ? { text: 'enough — confirm', color: '#93C5FD' } : { text: v.guests ? `needs ${v.min}` : 'open, on sale', color: v.guests ? '#FCD34D' : '#93C5FD' }
  }
  const card = { marginBottom: '12px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '12px', padding: '14px' }
  const cardLabel = { fontSize: '11px', fontWeight: 600, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.6)' }

  if (compact) return (
    <>
      <div style={{ ...card, background: 'rgba(252,211,77,0.06)', border: '1px solid rgba(252,211,77,0.30)', display: 'grid', gap: '10px' }}>
        <div style={{ ...cardLabel, color: '#FDE68A' }}>DECIDE · DOES THE NIGHT RUN?</div>
        {decision}
        {adviceBox}
        {s?.needsDecision && <div style={{ fontSize: '12px', color: '#FCD34D' }}>Decision needed by 7 PM{s.newest && s.newest.guests > 0 && s.newest.state === 'open' ? ` (final van ${s.newest.n} reminder at 8 PM)` : ''}.</div>}
      </div>
      <div style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
          <div style={cardLabel}>VANS &amp; HOSTS · {d.taken}/{d.capacity ?? '∞'} SEATS</div>
          <button type="button" style={{ ...pill(details), height: '32px', fontSize: '12px' }} onClick={() => setDetails((x) => !x)}>{details ? 'Hide details' : 'Details'}</button>
        </div>
        {s && s.vans.map((v: any) => {
          const st = statusOf(v)
          return (
            <div key={v.n} style={{ padding: '8px 0', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '58px 48px minmax(0, 1fr) 110px', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
                <b>Van {v.n}</b>
                <span>{v.guests}/{v.seats}</span>
                <span style={{ color: st.color, fontSize: '12px' }}>{st.text}{v.big ? ' · big' : ''}</span>
                {hostSelect(v)}
              </div>
              {details && <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.6)', marginTop: '4px' }}>{list(d.split.vans[v.n - 1] ?? [])}</div>}
            </div>
          )
        })}
        {d.split.over.length > 0 && <div style={{ color: '#FCA5A5', fontSize: '12px', margin: '4px 0' }}>⚠ Over capacity: {list(d.split.over)} — check OTA limits in Bókun.</div>}
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px' }}>
          {d.vanCount < (d.maxVans ?? 5) && (
            <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'add_van' }, `Add Van ${d.vanCount + 1}? Capacity goes to ${seatsAfterAdd} and sales reopen.${d.vanCount >= 2 ? ` Van ${d.vanCount} counts as running.` : ''} Raise the OTA limit in Bókun to ${seatsAfterAdd} too.`)}>+ Add van</button>
          )}
          {d.vanCount >= 2 && s?.newest && s.newest.guests === 0 && !s.over && (
            <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'remove_van' }, `Remove Van ${d.vanCount}? It has no guests.`)}>− Remove Van {d.vanCount}</button>
          )}
          {s?.newest && s.newest.state !== 'running' && <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'van2', state: 'running' }, `Run Van ${s.newest.n} tonight?`)}>✓ Run van {s.newest.n}</button>}
          {s?.newest && s.newest.state !== 'closed' && <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'van2', state: 'closed' }, `Close Van ${s.newest.n}? Sales stop; guests already in Van ${s.newest.n} stay booked until you send them options.`)}>Close van {s.newest.n}</button>}
          {s?.newest && s.newest.state !== 'open' && <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'van2', state: 'open' })}>Reopen sales</button>}
        </div>
        {d.vanCount >= 3 && <p style={{ fontSize: '12px', color: '#FDE68A', margin: '8px 0 0' }}>Set the OTA limit to {d.capacity} seats in Bókun (not changed from here).</p>}
        {details && (
          <div style={{ marginTop: '10px' }}>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <button disabled={busy} style={pill(d.vanCount === 1 && !d.bigVans)} onClick={() => post({ action: 'set_vans', count: 1 })}>Reset: 1 van (10)</button>
              <button disabled={busy} style={pill(d.vanCount === 2 && !d.bigVans)} onClick={() => post({ action: 'set_vans', count: 2 })}>Reset: 2 vans (20)</button>
            </div>
            {optionsSection}
          </div>
        )}
        {error && <p role="alert" style={{ color: '#FCA5A5', fontSize: '12px', margin: '8px 0 0' }}>{error}</p>}
      </div>
    </>
  )
  return (
    <div style={{ marginBottom: '16px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '10px', padding: '12px' }}>
      <div style={{ fontSize: '11px', fontWeight: 600, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.45)', marginBottom: '8px' }}>VANS</div>
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        <button disabled={busy} style={pill(d.vanCount === 1 && !d.bigVans)} onClick={() => post({ action: 'set_vans', count: 1 })}>1 van (10)</button>
        <button disabled={busy} style={pill(d.vanCount === 2 && !d.bigVans)} onClick={() => post({ action: 'set_vans', count: 2 })}>2 vans (20)</button>
        {d.vanCount < (d.maxVans ?? 5) && (
          <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'add_van' }, `Add Van ${d.vanCount + 1}? Capacity goes to ${seatsAfterAdd} and sales reopen.${d.vanCount >= 2 ? ` Van ${d.vanCount} counts as running.` : ''} Raise the OTA limit in Bókun to ${seatsAfterAdd} too.`)}>+ Add van (→ {seatsAfterAdd})</button>
        )}
        {d.vanCount >= 2 && s?.newest && s.newest.guests === 0 && !s.over && (
          <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'remove_van' }, `Remove Van ${d.vanCount}? It has no guests.`)}>− Remove Van {d.vanCount}</button>
        )}
      </div>
      <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.5)', margin: '6px 0 0' }}>{d.taken} guest(s) booked · {d.capacity ?? '∞'} seats · {d.vanCount} van{d.vanCount === 1 ? '' : 's'}{d.bigVans ? ` (${d.bigVans} bigger)` : ''}</p>
      {d.vanCount >= 3 && <p style={{ fontSize: '12px', color: '#FDE68A', margin: '4px 0 0' }}>Bókun isn’t changed from here: set the OTA limit to {d.capacity} seats in Bókun.</p>}

      {s && (
        <div style={{ marginTop: '10px', fontSize: '13px', display: 'grid', gap: '8px' }}>
          {s.vans.map((v: any) => {
            const isNewest = s.newest && v.n === s.newest.n
            const taken = new Set((d.hosts ?? []).filter((h: string | null, i: number) => h && i !== v.n - 1))
            return (
              <div key={v.n}>
                <b>🚐 Van {v.n}: {v.guests}/{v.seats}</b>{v.big ? ' (bigger van)' : ''}{' '}
                {v.n === 1 ? (
                  <span style={{ color: v.ok ? '#6EE7B7' : '#FCD34D' }}>{v.ok ? '✓ runs' : `needs ${v.min} to run`}</span>
                ) : !isNewest ? (
                  <span style={{ color: '#6EE7B7' }}>✓ running</span>
                ) : (
                  <span style={{ color: v.state === 'running' ? '#6EE7B7' : v.state === 'closed' ? 'rgba(255,255,255,0.5)' : v.ok ? '#93C5FD' : '#FCD34D' }}>
                    {v.state === 'running' ? '✓ running' : v.state === 'closed' ? 'closed (no more sales)' : v.ok ? 'enough guests — confirm it runs' : `needs ${v.min} to run`}
                  </span>
                )}
                <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.55)' }}>{list(d.split.vans[v.n - 1] ?? [])}</div>
                {v.n >= 2 && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px', fontSize: '12px', color: 'rgba(255,255,255,0.7)' }}>
                    Van {v.n} host
                    <select value={d.hosts?.[v.n - 1] ?? ''} disabled={busy} onChange={(e) => post({ action: 'set_host', van: v.n, name: e.target.value || null })}
                      style={{ height: '32px', borderRadius: '8px', padding: '0 8px', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.15)', color: '#fff', fontSize: '13px' }}>
                      <option value="">Choose…</option>
                      {Array.from(new Set([...hostNames, ...(d.hosts?.[v.n - 1] ? [d.hosts[v.n - 1]] : [])])).filter((h) => h === d.hosts?.[v.n - 1] || !taken.has(h)).map((h) => <option key={h} value={h}>{h}</option>)}
                    </select>
                  </label>
                )}
                {isNewest && (
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                    {v.state !== 'running' && <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'van2', state: 'running' }, `Run Van ${v.n} tonight?`)}>✓ Run van {v.n}</button>}
                    {v.state !== 'closed' && <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'van2', state: 'closed' }, `Close Van ${v.n}? Sales stop; guests already in Van ${v.n} stay booked until you send them options.`)}>Close van {v.n}</button>}
                    {v.state !== 'open' && <button disabled={busy} style={pill(false)} onClick={() => post({ action: 'van2', state: 'open' })}>Reopen sales</button>}
                  </div>
                )}
              </div>
            )
          })}
          {d.split.over.length > 0 && <div style={{ color: '#FCA5A5' }}>⚠ Over capacity: {list(d.split.over)} — check OTA limits in Bókun.</div>}
          {adviceBox}
          {s.needsDecision && <div style={{ fontSize: '12px', color: '#FCD34D' }}>Decision needed by 7 PM{s.newest && s.newest.guests > 0 && s.newest.state === 'open' ? ` (final van ${s.newest.n} reminder at 8 PM)` : ''}.</div>}
        </div>
      )}
      {optionsSection}
      {error && <p role="alert" style={{ color: '#FCA5A5', fontSize: '12px', margin: '8px 0 0' }}>{error}</p>}
    </div>
  )
}
