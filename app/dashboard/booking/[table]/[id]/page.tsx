'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'

// Change booking (ops Phase 4): one panel for website and OTA bookings, with
// the four options. Same-day rule: refunds locked from 7 PM on the night.

const baht = (n: number) => `฿${Math.round(n ?? 0).toLocaleString()}`
const card = 'rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5'
const btn = 'rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-40'
function pretty(d: string) {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
}
const STATUS: Record<string, string> = { confirmed: 'Booked', booked: 'Booked', rescheduled: 'Moved', refunded: 'Refunded', didnt_happen_refund_owed: 'Refund owed', cancelled: 'Cancelled', attended: 'Attended', no_show: 'No-show', late_cancel_paid: 'Late cancel – paid' }

export default function ChangeBookingPage({ params }: { params: { table: string; id: string } }) {
  const url = `/api/admin/change-booking/${params.table}/${params.id}`
  const [d, setD] = useState<any>(null)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [copyText, setCopyText] = useState('')
  const [busy, setBusy] = useState(false)
  const [pick, setPick] = useState('')          // date chosen for options 2 and 3
  const [message, setMessage] = useState('')
  const [override, setOverride] = useState(false)
  const [force, setForce] = useState(false)

  const load = useCallback(async () => {
    const r = await fetch(url, { cache: 'no-store' }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : {}
    if (r?.ok) { setD(j); setError('') } else setError(j.error || 'Could not load the booking.')
  }, [url])
  useEffect(() => { load() }, [load])

  async function act(action: string, ask?: string) {
    if (ask && !confirm(ask)) return
    const date = d?.dates.find((x: any) => x.date === pick)
    setBusy(true); setError(''); setDone(''); setCopyText('')
    const r = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, override, force, message: message || null, targetEventId: date?.eventId ?? null, targetDate: date && !date.eventId ? date.date : null }),
    }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : { error: 'Connection problem.' }
    setBusy(false)
    if (!r?.ok) { setError(j.error || 'Could not save.'); return }
    if (j.platformMessage) { setCopyText(j.platformMessage); setDone(`Paste this in the ${j.platform} inbox. When the guest says yes, use option 2.`); return }
    const mail = j.email === 'sent' ? ' The guest was emailed.' : j.email === 'no_email' ? ' No email on file — tell the guest yourself.' : j.email === 'failed' ? ' The email didn’t send — tell the guest yourself.' : ''
    setDone(
      action === 'refund' ? (j.todo ?? (j.refundMode === 'manual' ? 'Cancelled. Send the refund by hand (no card payment on file).' : 'Cancelled and refunded to the card.') + mail)
        : action === 'refund_done' ? 'Marked as refunded.'
          : action === 'move' ? `Moved to ${pretty(j.eventDate)}.${mail}${j.platformTodo ? ' ' + j.platformTodo : ''}`
            : action === 'propose' ? `New date sent.${mail}${j.link ? ` Guest link: ${j.link}` : ''}`
              : `Saved as ${baht(j.amount)} credit for 12 months.${mail}`,
    )
    setPick(''); setMessage(''); setOverride(false); setForce(false)
    await load()
  }

  if (error && !d) return <div className="mx-auto max-w-2xl px-4 py-8 text-white/70">{error}</div>
  if (!d) return <div className="mx-auto max-w-2xl px-4 py-8 text-sm text-white/40">Loading booking…</div>

  const b = d.booking
  const ota = d.table === 'ota_bookings'
  const chosen = d.dates.find((x: any) => x.date === pick)
  return (
    <div className="mx-auto max-w-2xl px-4 pb-16 pt-6 font-inter text-white sm:px-6">
      <Link href={b.eventId ? `/dashboard?night=${b.eventId}&date=${b.eventDate}` : '/dashboard?tab=bookings'} className="text-xs text-white/50 hover:underline">← Back</Link>
      <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-accent-primary">Change booking</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">{b.guestName} · {b.quantity} guest{b.quantity === 1 ? '' : 's'}</h1>

      <dl className={`${card} mt-4 grid grid-cols-[110px_1fr] gap-y-1.5 text-sm`}>
        <dt className="text-white/50">Booked on</dt><dd>{b.sourceLabel}{ota ? ' · OTA' : ''}</dd>
        <dt className="text-white/50">Night</dt><dd>{pretty(b.eventDate)} · {b.nightName}{b.bookedFor && b.bookedFor !== b.eventDate ? <span className="text-white/50"> (first booked for {pretty(b.bookedFor)})</span> : null}</dd>
        {b.code && <><dt className="text-white/50">Code</dt><dd>{b.code}</dd></>}
        <dt className="text-white/50">Paid</dt><dd>{baht(b.paid)}{ota ? <span className="text-white/50"> (held by {b.sourceLabel})</span> : null}</dd>
        <dt className="text-white/50">Contact</dt><dd className="break-all">{b.email ?? (ota ? `No email (${b.sourceLabel} inbox)` : 'No email')}</dd>
        <dt className="text-white/50">Status</dt><dd>{STATUS[b.status] ?? b.status}</dd>
      </dl>

      {error && <p className="mt-4 rounded-xl border border-rose-400/40 bg-rose-500/10 p-3 text-sm text-rose-200">{error}</p>}
      {done && <p className="mt-4 break-words rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-3 text-sm text-emerald-200">{done}</p>}
      {copyText && (
        <div className={`${card} mt-3`}>
          <pre className="whitespace-pre-wrap font-inter text-sm text-white/85">{copyText}</pre>
          <button className={`${btn} mt-3 border border-white/15`} onClick={() => navigator.clipboard?.writeText(copyText)}>Copy message</button>
        </div>
      )}

      {d.refundOwed && (
        <div className={`${card} mt-4 border-amber-300/40`}>
          <b>Refund owed on {b.sourceLabel}</b>
          <p className="mt-1 text-sm text-white/60">Refund it on the platform, then tap here so it leaves Mission Control.</p>
          <button disabled={busy} onClick={() => act('refund_done')} className={`${btn} mt-3 bg-emerald-600`}>Refund done</button>
        </div>
      )}

      {!d.active ? (
        !d.refundOwed && <p className={`${card} mt-4 text-sm text-white/60`}>This booking isn’t active any more, so there’s nothing to change.</p>
      ) : (
        <>
          {d.openOption && <p className="mt-4 rounded-xl border border-amber-300/30 bg-amber-400/10 p-3 text-sm text-amber-100">This guest already has a choice link waiting (sent {pretty(d.openOption.sent_at.slice(0, 10))}). See the night’s Vans box.</p>}

          <h2 className="mb-2 mt-6 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/45">Choose one</h2>

          {/* 1. Refund */}
          <section className={card}>
            <b>1. Cancel with refund</b>
            <p className="mt-1 text-sm text-white/60">{ota ? `Marks it “refund owed”. You refund on ${b.sourceLabel}; it stays on Mission Control until you tap Refund done.` : b.hasCard ? `Stripe refunds ${baht(b.paid)} to the card and the guest is emailed.` : 'No card payment on file: the booking is cancelled and you send the refund by hand.'}</p>
            {d.refundLocked && (
              <label className="mt-2 flex items-center gap-2 text-sm text-amber-200">
                <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} />
                Same-day rule: non-refundable from 7 PM on the night. Override
              </label>
            )}
            <button disabled={busy || (d.refundLocked && !override)} onClick={() => act('refund', ota ? `Mark ${b.guestName}'s booking as refund owed on ${b.sourceLabel}?` : `Cancel and refund ${baht(b.paid)} to ${b.guestName}? This can't be undone.`)}
              className={`${btn} mt-3 bg-rose-600`}>{ota ? 'Mark refund owed' : 'Cancel & refund'}</button>
          </section>

          {/* Date for 2 and 3 */}
          <section className={`${card} mt-3`}>
            <b>Pick the new night</b> <span className="text-sm text-white/50">(for options 2 and 3)</span>
            <div className="mt-3 flex flex-wrap gap-2">
              {d.dates.slice(0, 16).map((x: any) => (
                <button key={x.date} onClick={() => setPick(x.date)} title={x.kind === 'weekend' ? 'No night set up yet — created OFF when used' : x.nightName}
                  className={`rounded-full border px-3 py-1 text-sm ${pick === x.date ? 'border-accent-primary bg-accent-primary/20' : 'border-white/15 text-white/80'}`}>
                  {pretty(x.date)}{x.kind === 'weekend' ? ' *' : ''}
                </button>
              ))}
              {d.dates.length > 16 && (
                <select value={d.dates.slice(0, 16).some((x: any) => x.date === pick) ? '' : pick} onChange={(e) => setPick(e.target.value)} className="rounded-full border border-white/15 bg-transparent px-3 py-1 text-sm">
                  <option value="">More…</option>
                  {d.dates.slice(16).map((x: any) => <option key={x.date} value={x.date}>{pretty(x.date)} · {x.nightName}</option>)}
                </select>
              )}
            </div>
            {chosen && <p className="mt-2 text-xs text-white/50">{chosen.nightName}{chosen.kind === 'weekend' ? ' — no night on the calendar yet; it’s created OFF when you move or the guest accepts' : ''}</p>}
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={2} maxLength={1000} placeholder="Message to the guest (optional) — e.g. why we need to move"
              className="mt-3 w-full rounded-lg border border-white/15 bg-transparent px-3 py-2 text-sm" />
          </section>

          {/* 2. Move */}
          <section className={`${card} mt-3`}>
            <b>2. Move to the night I picked</b>
            <p className="mt-1 text-sm text-white/60">Moved now — only when the guest already agreed. {ota ? `Reports show the real night and the Bókun sync won’t move it back. Change it on ${b.sourceLabel} too.` : 'The guest gets the new ticket by email.'}</p>
            <label className="mt-2 flex items-center gap-2 text-xs text-white/50"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> Allow even if the night is full</label>
            <button disabled={busy || !pick} onClick={() => act('move', `Move ${b.guestName} to ${pretty(pick)} now?`)} className={`${btn} mt-3 border border-white/20`}>Move now</button>
          </section>

          {/* 3. Propose */}
          <section className={`${card} mt-3`}>
            <b>3. Propose the night to the guest</b>
            <p className="mt-1 text-sm text-white/60">{ota ? `Gives you a message to paste in the ${b.sourceLabel} inbox. Nothing moves until they say yes (then use option 2).` : b.email ? 'The guest gets an email to accept it, keep credit or ask for a refund. No answer in 48 h → credit.' : 'No email on file — move it directly instead.'}</p>
            <button disabled={busy || !pick || (!ota && !b.email)} onClick={() => act('propose')} className={`${btn} mt-3 border border-white/20`}>{ota ? 'Write the message' : 'Send to guest'}</button>
          </section>

          {/* 4. Credit */}
          <section className={`${card} mt-3`}>
            <b>4. Save as credit</b>
            {ota ? (
              <p className="mt-1 text-sm text-white/60">Not for OTA bookings — the money stays with {b.sourceLabel}.</p>
            ) : (
              <>
                <p className="mt-1 text-sm text-white/60">Booking cancelled; {baht(b.paid)} kept as credit for 12 months, usable on any night. The guest is emailed and can still ask for a refund.</p>
                <button disabled={busy || !d.canCredit || !b.email} onClick={() => act('credit', `Cancel and keep ${baht(b.paid)} as credit for ${b.guestName}?`)} className={`${btn} mt-3 border border-white/20`}>Save as credit</button>
              </>
            )}
          </section>
        </>
      )}
    </div>
  )
}
