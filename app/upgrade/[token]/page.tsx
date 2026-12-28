'use client'

import { useCallback, useEffect, useState } from 'react'

// Guest page: pay the difference and move to another night (lib/upgrades.ts).
const pretty = (d: string) => { const [y, m, day] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' }) }
const baht = (n: number) => `฿${Math.round(n ?? 0).toLocaleString('en-US')}`
const clock = (t: string | null) => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return ` · ${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }
const card: React.CSSProperties = { background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: '16px', padding: '18px', marginBottom: '14px' }
const muted: React.CSSProperties = { fontSize: '14px', color: 'rgba(255,255,255,0.72)', margin: '4px 0 0', lineHeight: 1.5 }
const mainBtn: React.CSSProperties = { display: 'block', width: '100%', boxSizing: 'border-box', padding: '16px', borderRadius: '12px', border: 'none', background: 'linear-gradient(135deg,#EA003A,#820065)', color: '#fff', fontWeight: 700, fontSize: '16px', fontFamily: 'inherit', textAlign: 'center', textDecoration: 'none', cursor: 'pointer' }
const secondBtn: React.CSSProperties = { ...mainBtn, marginTop: '10px', padding: '14px', background: 'transparent', border: '1px solid rgba(255,255,255,0.3)', fontSize: '15px', fontWeight: 600 }
const MAX_TRIES = 40

function Row({ l, v, strong }: { l: string; v: string; strong?: boolean }) {
  return <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: strong ? '17px' : '14px', fontWeight: strong ? 700 : 400, marginTop: '8px' }}><span>{l}</span><span>{v}</span></div>
}

export default function UpgradePage({ params }: { params: { token: string } }) {
  const [d, setD] = useState<any>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [paid, setPaid] = useState(false) // back from the payment page
  const [tries, setTries] = useState(0)
  const [sure, setSure] = useState(false) // on-page confirm: in-app browsers can block confirm()

  const load = useCallback(async () => {
    const r = await fetch(`/api/upgrade/${params.token}`, { cache: 'no-store' }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : { error: 'Connection problem. Please try again.' }
    if (r?.ok) { setD(j); setError('') } else setError(j.error || 'This link is not valid.')
  }, [params.token])
  useEffect(() => { setPaid(new URLSearchParams(window.location.search).get('paid') === '1'); load() }, [load])

  // Payment just finished: wait for the move to come through.
  const waiting = !!d && (d.state === 'paid' || (paid && d.state === 'open'))
  useEffect(() => {
    if (!waiting || tries >= MAX_TRIES) return
    const t = setTimeout(async () => { await load(); setTries((n) => n + 1) }, 2500)
    return () => clearTimeout(t)
  }, [waiting, tries, load])

  async function act(action: 'pay' | 'decline') {
    setBusy(true); setError('')
    const r = await fetch(`/api/upgrade/${params.token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : { error: 'Connection problem. Please try again.' }
    if (r?.ok && action === 'decline' && d.chooseUrl) { window.location.href = d.chooseUrl; return }
    if (r?.ok && j.url) { window.location.href = j.url; return }
    setBusy(false)
    if (r?.ok && j.processing) { setPaid(true); return }
    await load()
    if (!r?.ok) setError(j.error || 'Something went wrong. Please try again.')
  }

  const tickets = d ? `${d.quantity} ticket${d.quantity === 1 ? '' : 's'}` : ''
  return (
    <main style={{ minHeight: '100vh', background: '#1A0015', color: '#fff', fontFamily: 'Inter, sans-serif', padding: '28px 18px' }}>
      <div style={{ maxWidth: '460px', margin: '0 auto' }}>
        <a href="/" aria-label="Bangkok Club Crawl home" style={{ display: 'inline-block', marginBottom: '12px' }}><img src="/images/bcc-logo.png" alt="Bangkok Club Crawl" style={{ height: '50px', width: 'auto', display: 'block' }} /></a>
        {!d && !error && <p style={muted}>Loading your booking…</p>}
        {!d && error && <p style={card}>{error}</p>}

        {d && d.state === 'moved' && (
          <>
            <div style={{ ...card, border: '1px solid rgba(110,231,183,0.5)', background: 'rgba(16,185,129,0.12)' }}>
              <h1 style={{ fontSize: '22px', margin: 0 }}>You’re in for {d.to.nightName}!</h1>
              <p style={{ ...muted, color: '#fff' }}>Payment received. Your booking has moved, and your confirmation is on its way by email.</p>
            </div>
            <div style={card}>
              <b style={{ fontSize: '18px' }}>{d.current.nightName}</b>
              <p style={muted}>{pretty(d.current.date)}{clock(d.to.startTime)} · {tickets}</p>
              <Row l="First payment" v={baht(d.oldPaid)} />
              <Row l="Upgrade" v={baht(d.amount)} />
              <Row strong l="Total paid" v={baht(d.current.totalPaid)} />
            </div>
            {d.ticketUrl && <a href={d.ticketUrl} style={mainBtn}>Open my ticket</a>}
          </>
        )}

        {waiting && (
          <div style={card} role="status">
            <h1 style={{ fontSize: '20px', margin: 0 }}>Confirming your payment…</h1>
            <p style={muted}>{tries < MAX_TRIES ? 'This usually takes a few seconds. Please keep this page open.' : 'This is taking longer than usual. You’ll get an email as soon as it’s confirmed, so you can close this page.'}</p>
          </div>
        )}

        {d && !waiting && d.canPay && (
          <>
            <h1 style={{ fontSize: '24px', margin: '0 0 14px' }}>Your booking</h1>
            <div style={card}>
              <div style={{ fontSize: '13px', fontWeight: 600, color: 'rgba(255,255,255,0.7)' }}>Now</div>
              <b style={{ display: 'block', fontSize: '16px', marginTop: '4px' }}>{d.from.nightName}</b>
              <p style={muted}>{pretty(d.from.date)} · {tickets} · {baht(d.oldPaid)}</p>
            </div>
            <div style={{ ...card, border: '1px solid #EA003A', background: 'rgba(234,0,58,0.14)' }}>
              <div style={{ fontSize: '13px', fontWeight: 600, color: '#ffb3c4' }}>Move to</div>
              <b style={{ display: 'block', fontSize: '22px', marginTop: '4px' }}>{pretty(d.to.date)}</b>
              <p style={muted}>{d.to.nightName}{clock(d.to.startTime)}</p>
              {d.message && <p style={{ fontSize: '14px', margin: '10px 0 0', whiteSpace: 'pre-wrap' }}>{d.message}</p>}
              <div style={{ borderTop: '1px solid rgba(255,255,255,0.16)', marginTop: '12px', paddingTop: '4px' }}><Row strong l="Difference to pay" v={baht(d.amount)} /></div>
            </div>
            <p style={{ fontSize: '14px', margin: '0 0 12px' }}>Your spot is held until <b>{d.deadlineLabel}</b> (Bangkok time).</p>
            {error && <p role="alert" style={{ color: '#FCA5A5', fontSize: '14px' }}>{error}</p>}
            <button onClick={() => act('pay')} disabled={busy} style={{ ...mainBtn, opacity: busy ? 0.6 : 1 }}>{busy ? 'One moment…' : `Pay ${baht(d.amount)} and move`}</button>
            {!sure ? (
              <button onClick={() => (d.chooseUrl ? act('decline') : setSure(true))} disabled={busy} style={secondBtn}>{d.chooseUrl ? 'Choose something else' : `No thanks, keep ${pretty(d.from.date)}`}</button>
            ) : (
              <div style={{ ...card, marginTop: '14px' }} role="group" aria-label="Confirm">
                <b style={{ fontSize: '16px' }}>Keep {pretty(d.from.date)}?</b>
                <p style={muted}>We’ll release the spot held for you on {pretty(d.to.date)}.</p>
                <button onClick={() => act('decline')} disabled={busy} style={secondBtn}>Yes, keep {pretty(d.from.date)}</button>
                <button onClick={() => setSure(false)} disabled={busy} style={{ ...secondBtn, border: 'none' }}>Go back</button>
              </div>
            )}
          </>
        )}

        {d && !waiting && !d.canPay && d.state !== 'moved' && (
          <>
            <h1 style={{ fontSize: '24px', margin: '0 0 14px' }}>Your booking</h1>
            <div style={card}>
              {d.state === 'refunded' ? (
                <><b style={{ fontSize: '18px' }}>Your payment was refunded</b><p style={muted}>Your {baht(d.amount)} is on its way back to you. It can take a few days to show.</p></>
              ) : d.bookingActive ? (
                <><b style={{ fontSize: '18px' }}>You’re booked for {pretty(d.current.date)}</b><p style={muted}>The offer to move has ended, and you haven’t been charged. Your ticket still works.</p></>
              ) : (
                <><b style={{ fontSize: '18px' }}>This booking has changed</b><p style={muted}>Please check your latest email from us, or message us.</p></>
              )}
            </div>
            {d.bookingActive && d.ticketUrl && <a href={d.ticketUrl} style={mainBtn}>Open my ticket</a>}
          </>
        )}
        <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.6)', marginTop: '20px', textAlign: 'center' }}>Questions? Reply to our email or message us on WhatsApp.</p>
      </div>
    </main>
  )
}
