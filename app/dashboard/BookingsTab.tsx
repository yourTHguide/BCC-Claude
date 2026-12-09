'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

// Bookings tab (owner, 9 Dec 2026): every Club Crawl booking in one list —
// website and imported (Bókun / OTA). Search by name, code or date; filter by
// platform, dates and status. Tap a booking for everything we know about the
// guest (incl. what they filled in on /night) and Change booking.

const SOURCE_COLOR: Record<string, string> = { website: '#EA003A', airbnb: '#FF5A5F', gyg: '#FF5533', getyourguide: '#FF5533', viator: '#2BA84A', klook: '#FF6B00' }
const PERIODS: [string, string][] = [['upcoming', 'Upcoming'], ['this-week', 'This week'], ['next-week', 'Next week'], ['this-month', 'This month'], ['next-month', 'Next month'], ['last-30', 'Last 30 days'], ['all', 'All dates']]
const STATUSES: [string, string][] = [['active', 'Active'], ['refund-pending', 'Refund owed'], ['refunded', 'Refunded'], ['cancelled', 'Cancelled (website)'], ['all', 'Any status']]
const baht = (n: number) => `฿${Math.round(n ?? 0).toLocaleString()}`
function pretty(d: string) {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
}
function waLink(phone: string | null | undefined, name: string, night: string, date: string) {
  const raw = phone ?? ''
  let digits = raw.replace(/\D/g, '')
  if (!raw.trim().startsWith('+') && /^0\d{9}$/.test(digits)) digits = '66' + digits.slice(1)
  if (digits.length < 8) return null
  const first = name.trim().split(/\s+/)[0] || 'there'
  return `https://wa.me/${digits}?text=${encodeURIComponent(`Hi ${first}, this is Bangkok Club Crawl about your booking for ${night} on ${pretty(date)}. `)}`
}
function statusOf(r: any): { label: string; color: string } {
  if (r.kind === 'website' && r.status === 'cancelled') return r.bookingStatus === 'refunded' ? { label: 'Cancelled · refunded', color: '#9CA3AF' } : { label: 'Cancelled', color: '#9CA3AF' }
  if (r.bookingStatus === 'refunded') return { label: 'Refunded', color: '#9CA3AF' }
  if (r.bookingStatus === 'didnt_happen_refund_owed') return { label: 'Refund owed', color: '#FBBF24' }
  if (r.bookingStatus === 'rescheduled') return { label: 'Moved', color: '#93C5FD' }
  if (r.attendance === 'checked_in') return { label: 'Checked in', color: '#6EE7B7' }
  if (r.attendance === 'no_show') return { label: 'No-show', color: '#FCA5A5' }
  return { label: 'Booked', color: '#6EE7B7' }
}

const input = 'h-10 rounded-lg border border-white/15 bg-white/[0.04] px-3 text-sm text-white outline-none focus:border-white/40'
const chip = (on: boolean) => `rounded-full border px-3 py-1 text-xs ${on ? 'border-white/60 bg-white/15 text-white' : 'border-white/15 text-white/60'}`

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  if (v == null || v === '') return null
  return <><dt className="text-white/45">{k}</dt><dd className="min-w-0 break-words">{v}</dd></>
}

export default function BookingsTab() {
  const [q, setQ] = useState('')
  const [period, setPeriod] = useState('upcoming')
  const [source, setSource] = useState('')
  const [status, setStatus] = useState('active')
  const [d, setD] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [resend, setResend] = useState<Record<string, string>>({})
  const seq = useRef(0)

  const load = useCallback(async () => {
    const my = ++seq.current
    setLoading(true)
    const p = new URLSearchParams({ period, status, ...(source ? { source } : {}), ...(q.trim() ? { q: q.trim() } : {}) })
    const r = await fetch(`/api/admin/dashboard/all-bookings?${p}`, { cache: 'no-store' }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : { error: 'Connection problem.' }
    if (my !== seq.current) return   // a newer search is on its way
    setD(r?.ok ? j : { error: j.error || 'Could not load bookings.', groups: [], total: { bookings: 0, guests: 0 }, sources: [] })
    setLoading(false)
  }, [period, source, status, q])
  // Search as you type (short pause), filters at once.
  useEffect(() => { const t = setTimeout(load, q ? 300 : 0); return () => clearTimeout(t) }, [load, q])

  async function resendEmail(id: string) {
    setResend((s) => ({ ...s, [id]: 'Sending…' }))
    const r = await fetch('/api/resend-confirmation', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bookingId: id }) }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : {}
    setResend((s) => ({ ...s, [id]: r?.ok && j.success ? '✓ Sent' : 'Failed — retry' }))
  }

  return (
    <div className="font-inter text-white">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-xl font-semibold">Bookings</h1>
        {d && <p className="text-xs text-white/45">{d.total.bookings} booking{d.total.bookings === 1 ? '' : 's'} · {d.total.guests} active guest{d.total.guests === 1 ? '' : 's'}{loading ? ' · updating…' : ''}</p>}
      </div>

      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, booking code, email, phone or date (e.g. 16 Dec)" className={`${input} w-full`} aria-label="Search bookings" />

      <div className="mt-3 flex flex-wrap gap-2">
        <button className={chip(!source)} onClick={() => setSource('')}>All platforms</button>
        {(d?.sources ?? []).map((s: any) => (
          <button key={s.value} className={chip(source === s.value)} onClick={() => setSource(source === s.value ? '' : s.value)}>
            <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: SOURCE_COLOR[s.value] ?? '#A1A1AA' }} />{s.label}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <select value={period} onChange={(e) => setPeriod(e.target.value)} className={input} aria-label="Dates">{PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={input} aria-label="Status">{STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        {q && period !== 'all' && <button className="text-xs text-white/60 underline" onClick={() => setPeriod('all')}>Search all dates</button>}
      </div>

      {d?.error && <p className="mt-4 text-sm text-rose-300">{d.error}</p>}
      {d && d.groups.length === 0 && !d.error && <p className="mt-6 rounded-xl border border-white/10 bg-white/[0.03] p-6 text-center text-sm text-white/50">No bookings match{period !== 'all' ? ' — try “All dates”' : ''}.</p>}
      {!d && <p className="mt-6 text-sm text-white/40">Loading bookings…</p>}

      <div className="mt-5 space-y-5">
        {(d?.groups ?? []).map((g: any) => (
          <section key={g.key}>
            <div className="mb-2 flex items-baseline justify-between gap-2 text-xs text-white/50">
              <span><b className="text-sm text-white/85">{pretty(g.eventDate)}</b> · {g.nightName}</span>
              <span>{g.guests}{g.capacity ? `/${g.capacity}` : ''} guests</span>
            </div>
            <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.03]">
              {g.rows.map((r: any) => {
                const key = `${r.kind}:${r.id}`
                const st = statusOf(r)
                const phone = r.whatsapp || r.phone || r.guestInfo?.phone || null
                const wa = waLink(phone, r.guestName, r.nightName, r.eventDate)
                const isOpen = open === key
                const table = r.kind === 'website' ? 'bookings' : 'ota_bookings'
                return (
                  <li key={key}>
                    <button onClick={() => setOpen(isOpen ? null : key)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-white/[0.04]" aria-expanded={isOpen}>
                      <span className="h-8 w-[3px] shrink-0 rounded-full" style={{ background: SOURCE_COLOR[r.source] ?? '#A1A1AA' }} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{r.guestName}{r.guestInfo ? <span title="Filled in their details on /night" className="ml-1 text-emerald-300">✓</span> : null}</span>
                        <span className="block truncate text-xs text-white/50">{r.sourceLabel} · {r.quantity} guest{r.quantity === 1 ? '' : 's'}{r.code ? ` · ${r.code}` : ''}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-sm">{baht(r.totalPaid)}</span>
                        <span className="block text-[11px]" style={{ color: st.color }}>{st.label}</span>
                      </span>
                      <span className="shrink-0 text-white/40">{isOpen ? '▾' : '▸'}</span>
                    </button>
                    {isOpen && (
                      <div className="border-t border-white/[0.06] bg-black/20 px-4 py-4 text-sm">
                        <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1.5">
                          <Row k="Booked on" v={r.sourceLabel} />
                          <Row k="Code" v={r.code} />
                          <Row k="Night" v={`${pretty(r.eventDate)} · ${r.nightName}`} />
                          <Row k="First booked for" v={r.bookedForDate && r.bookedForDate !== r.eventDate ? pretty(r.bookedForDate) : null} />
                          <Row k="Guests" v={r.quantity} />
                          <Row k="Names" v={r.attendees?.length ? r.attendees.join(', ') : null} />
                          <Row k="Paid" v={`${baht(r.totalPaid)}${r.kind === 'ota' ? ` (via ${r.sourceLabel})` : r.paymentMethod ? ` · ${r.paymentMethod}` : ''}`} />
                          <Row k="Email" v={r.email} />
                          <Row k="Phone / WhatsApp" v={r.whatsapp || r.phone} />
                          <Row k="Status" v={st.label} />
                          <Row k="Booked" v={r.createdAt ? new Date(r.createdAt).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null} />
                        </dl>
                        {r.guestInfo ? (
                          <div className="mt-3 rounded-xl border border-emerald-400/30 bg-emerald-500/[0.07] p-3">
                            <div className="text-xs font-semibold uppercase tracking-wider text-emerald-300/90">Filled in by the guest (/night)</div>
                            <dl className="mt-2 grid grid-cols-[120px_1fr] gap-x-3 gap-y-1">
                              <Row k="Name" v={r.guestInfo.name} />
                              <Row k="Email" v={r.guestInfo.email} />
                              <Row k="WhatsApp" v={r.guestInfo.phone} />
                              <Row k="When" v={new Date(r.guestInfo.at).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} />
                            </dl>
                          </div>
                        ) : (
                          <p className="mt-3 text-xs text-white/40">The guest hasn’t filled in their details on /night yet.</p>
                        )}
                        {r.notes && (
                          <details className="mt-3 text-xs text-white/55">
                            <summary className="cursor-pointer">History</summary>
                            <div className="mt-1 space-y-0.5">{String(r.notes).split(' | ').map((n: string, i: number) => <p key={i}>{n}</p>)}</div>
                          </details>
                        )}
                        <div className="mt-4 flex flex-wrap gap-2">
                          <a href={`/dashboard/booking/${table}/${r.id}`} className="rounded-lg bg-[#EA003A] px-4 py-2 text-sm font-semibold text-white">Change booking</a>
                          {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-[#25D366] px-4 py-2 text-sm font-semibold text-[#062b14]">WhatsApp</a>}
                          {r.kind === 'website' && r.status === 'confirmed' && r.email && (
                            <button onClick={() => resendEmail(r.id)} className="rounded-lg border border-white/20 px-4 py-2 text-sm">{resend[r.id] ?? 'Resend ticket email'}</button>
                          )}
                          {r.eventId && <a href={`/dashboard?night=${r.eventId}&date=${r.eventDate}`} className="rounded-lg border border-white/20 px-4 py-2 text-sm">Open the night</a>}
                        </div>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}
