'use client'

import { useEffect, useState } from 'react'
import { needsReport } from '@/lib/hostPayout'
import { ACADEMY_FOR_HOSTS } from '@/lib/features'

// The host's Brief for one night: what they need before and during the crawl.
// Every item shows, set or not, so the host can see what is still missing.

const card = { background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '12px', padding: '14px 16px', marginBottom: '10px' }
const head = { fontWeight: 600, fontSize: '10px', letterSpacing: '0.15em', textTransform: 'uppercase' as const, color: 'rgba(255,255,255,0.45)', margin: '0 0 8px' }
const missing = { fontSize: '13px', color: 'rgba(255,255,255,0.40)', margin: 0 }
const btn = { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', height: '44px', borderRadius: '10px', fontWeight: 600, fontSize: '14px', textDecoration: 'none' }

function time12(t: string | null) {
  if (!t) return null
  const [h, m] = t.split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}
// A contact that is just a phone number becomes tap-to-call / WhatsApp.
function phoneOf(s: string | null) {
  const digits = (s ?? '').replace(/[^\d+]/g, '')
  return digits.replace(/\D/g, '').length >= 8 ? digits : null
}

export default function HostBrief({ event, headcount, onTab, expenseCount = 0, reportLabel = 'Night report', reportDone = false, onChanged }: { event: any; headcount: { total: number; checkedIn: number }; onTab: (t: 'guests' | 'expenses' | 'report') => void; expenseCount?: number; reportLabel?: string; reportDone?: boolean; onChanged?: () => void }) {
  const [busy, setBusy] = useState(false)
  // Nights before reports started: just confirm you hosted (no report).
  const legacy = !needsReport(event.eventDate)
  async function confirmHosted() {
    setBusy(true)
    await fetch(`/api/admin/host/events/${event.id}/report`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'confirm_hosted' }) }).catch(() => null)
    setBusy(false)
    onChanged?.()
  }
  const route = ['venue1', 'venue2', 'venue3', 'venue4'].map((k) => event.venueRoute?.[k]).filter(Boolean) as string[]
  const routeKeys = ['venue1', 'venue2', 'venue3', 'venue4'].filter((k) => event.venueRoute?.[k])
  // Guests at each venue (what we settle with the venue). Hosts aren't counted.
  const [vc, setVc] = useState<{ open: boolean; counts: Record<string, { guests: number; at: string }> } | null>(null)
  const [vcErr, setVcErr] = useState('')
  useEffect(() => {
    fetch(`/api/admin/host/events/${event.id}/venues`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then(setVc).catch(() => {})
  }, [event.id])
  async function setCount(key: string, guests: number) {
    if (!vc || guests < 0) return
    setVcErr('')
    setVc({ ...vc, counts: { ...vc.counts, [key]: { guests, at: new Date().toISOString() } } })
    const r = await fetch(`/api/admin/host/events/${event.id}/venues`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ venueKey: key, guests }) }).catch(() => null)
    if (!r?.ok) setVcErr('Not saved — check your connection and tap again.')
  }
  const startFor = (i: number) => {
    for (let j = i - 1; j >= 0; j--) { const c = vc?.counts[routeKeys[j]]; if (c) return c.guests }
    return headcount.checkedIn
  }
  const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Bangkok' })
  const stepBtn = { width: '34px', height: '34px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: '#fff', fontSize: '18px', lineHeight: 1, cursor: 'pointer', fontFamily: 'inherit' }
  const phone = phoneOf(event.vanOrTaxiContact)
  const start = time12(event.startTime)

  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '10px' }}>
        <div style={card}>
          <p style={head}>Starts</p>
          <div style={{ fontSize: '20px', fontWeight: 700 }}>{start ?? '—'}</div>
        </div>
        <button onClick={() => onTab('guests')} style={{ ...card, textAlign: 'left', cursor: 'pointer', color: '#fff', font: 'inherit' }}>
          <p style={head}>Guests</p>
          <div style={{ fontSize: '20px', fontWeight: 700 }}>{headcount.total}</div>
          <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.55)', whiteSpace: 'nowrap' }}>{headcount.checkedIn} checked in · <span style={{ color: '#fff' }}>Open list ›</span></div>
        </button>
      </div>

      {event.whatsappGroupLink ? (
        <a href={event.whatsappGroupLink} target="_blank" rel="noopener noreferrer" style={{ ...btn, height: '50px', marginBottom: '10px', background: '#25D366', color: '#062b14', fontSize: '15px', fontWeight: 700 }}>
          Open WhatsApp group
        </a>
      ) : (
        <div style={{ ...card, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '14px' }}>WhatsApp group</span>
          <span style={missing}>Not set yet</span>
        </div>
      )}

      <div style={card}>
        <p style={head}>Meeting point</p>
        {event.meetUpLocation ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
            <p style={{ fontSize: '15px', margin: 0, minWidth: 0, overflowWrap: 'anywhere' }}>{event.meetUpLocation}</p>
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.meetUpLocation + ', Bangkok')}`} target="_blank" rel="noopener noreferrer" style={{ flexShrink: 0, padding: '6px 12px', borderRadius: '999px', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', fontSize: '12px', fontWeight: 600, textDecoration: 'none', whiteSpace: 'nowrap' }}>
              📍 Map
            </a>
          </div>
        ) : <p style={missing}>Not set yet — the owner adds it before the night.</p>}
      </div>

      <div style={card}>
        <p style={head}>Route</p>
        {route.length > 0 && <p style={{ fontSize: '12px', lineHeight: 1.5, color: 'rgba(255,255,255,0.65)', margin: '-2px 0 6px' }}>{vc?.open === false ? 'Guest counts open on the night.' : 'Count everyone in the group when you arrive at each bar, not just your van. With two hosts, you both count the whole group. Guests only, not hosts.'}</p>}
        {route.length ? (
          <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {route.map((v, i) => (
              <li key={i} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '7px 0', borderTop: i ? '1px solid rgba(255,255,255,0.06)' : 'none' }}>
                <span style={{ width: '24px', height: '24px', borderRadius: '50%', background: '#EA003A', display: 'grid', placeItems: 'center', fontSize: '12px', fontWeight: 700, flexShrink: 0 }}>{i + 1}</span>
                <span style={{ fontSize: '15px', flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{v}</span>
                {vc?.open && (() => {
                  const key = routeKeys[i]
                  const c = vc.counts[key]
                  return c ? (
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                      <button type="button" aria-label={`One fewer guest at ${v}`} onClick={() => setCount(key, c.guests - 1)} disabled={c.guests <= 0} style={stepBtn}>–</button>
                      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: '34px' }}>
                        <b style={{ fontSize: '17px' }}>{c.guests}</b>
                        <span style={{ fontSize: '10px', color: 'rgba(255,255,255,0.5)' }}>✓ {hhmm(c.at)}</span>
                      </span>
                      <button type="button" aria-label={`One more guest at ${v}`} onClick={() => setCount(key, c.guests + 1)} style={stepBtn}>+</button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setCount(key, startFor(i))}
                      style={{ flexShrink: 0, height: '34px', padding: '0 10px', borderRadius: '8px', border: '1px dashed rgba(255,255,255,0.3)', background: 'transparent', color: '#fff', fontSize: '12px', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
                      Arrived · {startFor(i)}
                    </button>
                  )
                })()}
              </li>
            ))}
          </ol>
        ) : <p style={missing}>Not set yet.</p>}
        {vcErr && <p role="alert" style={{ fontSize: '12px', color: '#FCA5A5', margin: '6px 0 0' }}>{vcErr}</p>}
        {event.venueRoute?.backup && <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.65)', margin: '8px 0 0' }}>Backup: {event.venueRoute.backup}</p>}
        {event.venueRoute?.notes && <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.65)', margin: '4px 0 0' }}>Route notes: {event.venueRoute.notes}</p>}
      </div>

      <div style={card}>
        <p style={head}>Van / taxi</p>
        {event.vanOrTaxiContact ? (
          <>
            <p style={{ fontSize: '15px', margin: phone ? '0 0 10px' : 0 }}>{event.vanOrTaxiContact}</p>
            {phone && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <a href={`tel:${phone}`} style={{ ...btn, border: '1px solid rgba(255,255,255,0.2)', color: '#fff' }}>Call</a>
                <a href={`https://wa.me/${phone.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer" style={{ ...btn, border: '1px solid rgba(37,211,102,0.5)', color: '#25D366' }}>WhatsApp</a>
              </div>
            )}
          </>
        ) : <p style={missing}>Not set yet.</p>}
      </div>

      {ACADEMY_FOR_HOSTS && <div style={{ borderRadius: '12px', padding: '2px', background: 'linear-gradient(135deg,#EA003A,#820065)', marginBottom: '10px' }}>
        <div style={{ borderRadius: '10px', background: '#1A0015', padding: '12px', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
          <p style={{ ...head, gridColumn: '1 / -1', margin: 0, color: '#FF5C85' }}>Need help right now?</p>
          <a href="/dashboard/host/academy?k=situations" style={{ ...btn, height: '56px', flexDirection: 'column', gap: 0, border: '1px solid rgba(234,0,58,0.5)', background: 'rgba(234,0,58,0.14)', color: '#fff' }}>🆘 Situations</a>
          <a href="/dashboard/host/academy?k=icebreakers" style={{ ...btn, height: '56px', flexDirection: 'column', gap: 0, border: '1px solid rgba(255,255,255,0.15)', color: '#fff' }}>🎲 Icebreakers</a>
        </div>
      </div>}

      {event.specialNotes && (
        <div style={card}>
          <p style={head}>Notes from the owner</p>
          <p style={{ fontSize: '14px', margin: 0, whiteSpace: 'pre-wrap' }}>{event.specialNotes}</p>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '6px' }}>
        <button onClick={() => onTab('expenses')} style={{ ...btn, border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: '#fff', cursor: 'pointer' }}>{expenseCount ? `Expenses (${expenseCount}) ›` : '+ Add expense'}</button>
        {legacy ? (
          <button onClick={confirmHosted} disabled={busy || reportDone} style={{ ...btn, border: '1px solid rgba(110,231,183,0.5)', background: 'transparent', color: '#6EE7B7', cursor: reportDone ? 'default' : 'pointer' }}>{reportDone ? '✓ Hosted' : busy ? 'Saving…' : '✓ I hosted this night'}</button>
        ) : (
          <button onClick={() => onTab('report')} style={{ ...btn, border: 'none', background: 'linear-gradient(135deg,#EA003A,#820065)', color: '#fff', cursor: 'pointer' }}>📝 {reportLabel}</button>
        )}
      </div>
    </div>
  )
}
