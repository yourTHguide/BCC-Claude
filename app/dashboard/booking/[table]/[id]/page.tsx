'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import NightCalendar, { keyOf } from '../../NightCalendar'

// Change booking: one page for website and OTA bookings, in two paths
// (owner, 21 Dec 2026):
//   A. Let the guest choose — tick what they may pick (cancel & refund, save
//      as credit, reschedule), optionally suggest a night, send one link.
//      OTA: writes a message for the platform inbox instead.
//   B. Do it for the guest — they already agreed: move, refund or credit.
// "Where it stands" shows the open link and the guest's answer.
// Same-day rule: refunds locked from 7 PM on the night.

const baht = (n: number) => `฿${Math.round(n ?? 0).toLocaleString()}`
const card = 'rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5'
const btn = 'rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-40'
const pill = 'rounded-full border px-3 py-1.5 text-sm'
function pretty(d: string) {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
}
const STATUS: Record<string, string> = { confirmed: 'Booked', booked: 'Booked', rescheduled: 'Moved', refunded: 'Refunded', didnt_happen_refund_owed: 'Refund owed', cancelled: 'Cancelled', attended: 'Attended', no_show: 'No-show', late_cancel_paid: 'Late cancel – paid' }
const CHOICE_LABEL: Record<string, string> = { refund: 'Cancel & refund', credit: 'Save as credit', move: 'Reschedule' }
const RESOLVED: Record<string, string> = { refunded: 'Refunded', moved: 'Moved', credited: 'Kept as credit' }

// Deadline for paying the difference, as an ISO time. Bangkok is UTC+7 all year.
const HOUR = 3600_000
function deadlineISO(when: 'tomorrow' | '24h' | 'other', other: string): string | null {
  if (when === '24h') return new Date(Date.now() + 24 * HOUR).toISOString()
  if (when === 'other') { const t = new Date(`${other}:00+07:00`); return other && !Number.isNaN(t.getTime()) ? t.toISOString() : null }
  const tomorrow = new Date(Date.now() + 7 * HOUR + 24 * HOUR).toISOString().slice(0, 10)
  return new Date(`${tomorrow}T18:00:00+07:00`).toISOString()
}
const bkk = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso))

type Path = 'choose' | 'do'
type DoAction = 'move' | 'refund' | 'credit'

export default function ChangeBookingPage({ params }: { params: { table: string; id: string } }) {
  const url = `/api/admin/change-booking/${params.table}/${params.id}`
  const [d, setD] = useState<any>(null)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [copyText, setCopyText] = useState('')
  const [busy, setBusy] = useState(false)
  const [path, setPath] = useState<Path>('choose')
  const [allowed, setAllowed] = useState<string[]>(['move', 'credit', 'refund'])
  const [suggest, setSuggest] = useState('')    // A: suggested night (optional)
  const [doAction, setDoAction] = useState<DoAction>('move')
  const [pick, setPick] = useState('')          // B: night to move to
  const [message, setMessage] = useState('')
  const [override, setOverride] = useState(false)
  const [force, setForce] = useState(false)
  const [charge, setCharge] = useState(true)    // move: pay the difference first, or free
  const [when, setWhen] = useState<'tomorrow' | '24h' | 'other'>('tomorrow')
  const [other, setOther] = useState('')

  const load = useCallback(async () => {
    const r = await fetch(url, { cache: 'no-store' }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : {}
    if (r?.ok) {
      setD(j); setError('')
      if (j.table === 'ota_bookings') setAllowed((a) => a.filter((x) => x !== 'credit'))
    } else setError(j.error || 'Could not load the booking.')
  }, [url])
  useEffect(() => { load() }, [load])

  async function post(body: object) {
    setBusy(true); setError(''); setDone(''); setCopyText('')
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : { error: 'Connection problem.' }
    setBusy(false)
    if (!r?.ok) { setError(j.error || 'Could not save.'); return null }
    return j
  }
  const mailNote = (j: any) => j.email === 'sent' ? ' The guest was emailed.' : j.email === 'no_email' ? ' No email on file — tell the guest yourself.' : j.email === 'failed' ? ' The email didn’t send — send the link yourself.' : ''
  const dateFor = (k: string) => d?.dates.find((x: any) => keyOf(x) === k)

  async function sendChoice() {
    const s = dateFor(suggest)
    if (ota) {
      if (!s) { setError('Pick the night to suggest — the platform message needs one.'); return }
      const j = await post({ action: 'propose', message: message || null, targetEventId: s.eventId ?? null, targetDate: s.eventId ? null : s.date })
      if (j) { setCopyText(j.platformMessage); setDone(`Paste this in the ${j.platform} inbox. When the guest answers, use “Do it for the guest”.`) }
      return
    }
    const j = await post({ action: 'offer', allowed, message: message || null, targetEventId: s?.eventId ?? null })
    if (j) { setDone(`Link sent.${mailNote(j)}`); setMessage(''); setSuggest(''); await load() }
  }

  async function doIt() {
    const date = dateFor(pick)
    const ask = doAction === 'move' ? `Move ${b.guestName} to ${date ? pretty(date.date) : ''} now?`
      : doAction === 'refund' ? (ota ? `Mark ${b.guestName}'s booking as refund owed on ${b.sourceLabel}?` : `Cancel and refund ${baht(b.paid)} to ${b.guestName}? This can't be undone.`)
        : `Cancel and keep ${baht(b.paid)} as credit for ${b.guestName}?`
    if (!confirm(ask)) return
    const j = await post({ action: doAction, override, force, message: message || null, targetEventId: date?.eventId ?? null, targetDate: date && !date.eventId ? date.date : null })
    if (!j) return
    setDone(
      doAction === 'refund' ? (j.todo ?? (j.refundMode === 'manual' ? 'Cancelled. Send the refund by hand (no card payment on file).' : 'Cancelled and refunded to the card.') + mailNote(j) + (j.warning ? ` ⚠ ${j.warning}` : ''))
        : doAction === 'move' ? `Moved to ${pretty(j.eventDate)}.${mailNote(j)}${j.platformTodo ? ' ' + j.platformTodo : ''}`
          : `Saved as ${baht(j.amount)} credit for 12 months.${mailNote(j)}`,
    )
    setPick(''); setMessage(''); setOverride(false); setForce(false)
    await load()
  }

  async function sendCharge() {
    const deadline = deadlineISO(when, other)
    if (!deadline) { setError('Choose the date and time to hold the seat until.'); return }
    if (!confirm(`Ask ${b.guestName} to pay ${baht(diff)} by ${bkk(deadline)}? They move to ${pretty(picked.date)} once they pay.`)) return
    const j = await post({ action: 'charge', targetEventId: picked.eventId, deadline, force, message: message || null })
    if (!j) return
    setDone(j.email === 'sent' ? `Request for ${baht(j.amount)} sent.` : `Request ready, but ${j.email === 'no_email' ? 'there’s no email on file' : 'the email didn’t send'}. Copy the link below and send it yourself.`)
    setPick(''); setMessage(''); setForce(false)
    await load()
    window.scrollTo({ top: 0 })
  }
  async function withdrawCharge() {
    if (!confirm('Cancel this request? The guest stays on their current night.')) return
    const j = await post({ action: 'withdraw_charge' })
    if (j) { setDone('Request cancelled.'); await load() }
  }

  async function withdraw() {
    if (!confirm('Withdraw the link? The guest can no longer use it.')) return
    const j = await post({ action: 'withdraw' })
    if (j) { setDone('Link withdrawn.'); await load() }
  }

  if (error && !d) return <div className="mx-auto max-w-2xl px-4 py-8 text-white/70">{error}</div>
  if (!d) return <div className="mx-auto max-w-2xl px-4 py-8 text-sm text-white/40">Loading booking…</div>

  const b = d.booking
  const ota = d.table === 'ota_bookings'
  const o = d.openOption
  const picked = dateFor(pick)
  const suggested = dateFor(suggest)
  // Price of the picked night minus what they already paid (website only).
  const diffRaw = !ota && picked?.eventId && !picked.past && picked.price ? picked.price * b.quantity - b.paid - b.creditUsed : 0
  const diff = diffRaw >= 20 ? Math.round(diffRaw) : 0
  const up = d.upgrade
  const toggle = (c: string) => setAllowed((a) => (a.includes(c) ? a.filter((x) => x !== c) : [...a, c]))
  const futureDates = d.dates.filter((x: any) => !x.past)

  return (
    <div className="mx-auto max-w-2xl px-4 pb-16 pt-6 font-inter text-white sm:px-6">
      <Link href={b.eventId ? `/dashboard?night=${b.eventId}&date=${b.eventDate}&tab=bookings&booking=${d.id}` : '/dashboard?tab=bookings'} className="text-xs text-white/50 hover:underline">← Back</Link>
      <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-accent-primary">Change booking</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">{b.guestName} · {b.quantity} guest{b.quantity === 1 ? '' : 's'}</h1>
      <p className="mt-1 text-sm text-white/60">{pretty(b.eventDate)} · {b.nightName} · {b.sourceLabel} · {baht(b.paid)}{ota ? ` (held by ${b.sourceLabel})` : ''} · {STATUS[b.status] ?? b.status}</p>
      <p className="mt-0.5 break-all text-xs text-white/45">{b.code ? `${b.code} · ` : ''}{b.email ?? (ota ? `No email (${b.sourceLabel} inbox)` : 'No email')}{b.bookedFor && b.bookedFor !== b.eventDate ? ` · first booked for ${pretty(b.bookedFor)}` : ''}</p>

      {/* Where it stands */}
      <section className={`${card} mt-4`}>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/45">Where it stands</p>
        {up && ['open', 'paid', 'moved', 'expired', 'declined', 'refunded'].includes(up.state) && (
          <div className={`mt-3 space-y-2 rounded-xl border p-4 text-sm ${up.state === 'open' || up.state === 'paid' ? 'border-amber-300/40 bg-amber-400/10' : up.state === 'moved' ? 'border-emerald-400/40 bg-emerald-500/10' : 'border-white/15 bg-white/[0.04]'}`}>
            <p className="font-semibold">{({ open: `Waiting for ${baht(up.amount)}`, paid: `${baht(up.amount)} paid, moving them now`, moved: `Paid ${baht(up.amount)} and moved`, expired: `Not paid by ${up.deadlineLabel}`, declined: 'They chose to keep their night', refunded: `${baht(up.amount)} refunded` } as any)[up.state]}</p>
            {up.state === 'open' && <p>Moves to <b>{pretty(up.to.date)} · {up.to.nightName}</b> as soon as they pay. Seat held until <b>{up.deadlineLabel}</b>. If they don’t pay, they stay on {pretty(up.from.date)}.</p>}
            {up.state === 'moved' && <p className="text-white/75">From {pretty(up.from.date)} to {pretty(up.to.date)}. {baht(up.oldPaid)} + {baht(up.amount)} = {baht(up.oldPaid + up.amount)}. A refund returns both payments.</p>}
            {(up.state === 'expired' || up.state === 'declined') && <p className="text-white/75">Nothing changed, and the held seat is free again.</p>}
            {up.state === 'open' && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button className={`${btn} border border-white/25`} onClick={() => { navigator.clipboard?.writeText(up.link); setDone('Payment link copied.') }}>Copy payment link</button>
                <button disabled={busy} className={`${btn} border border-white/25`} onClick={withdrawCharge}>Cancel request</button>
              </div>
            )}
          </div>
        )}
        {o ? (
          <div className="mt-2 space-y-1 text-sm">
            {o.status === 'chosen' ? (
              <p className="text-amber-200"><b>Guest answered:</b> {o.choice === 'refund' ? `wants a refund of ${baht(b.paid)}` : o.choice === 'credit' ? 'wants credit' : `wants to move${o.preferredDate ? ` to ${pretty(o.preferredDate)}` : ''}`}{o.note ? ` — “${o.note}”` : ''}</p>
            ) : (
              <p><b>Link sent</b> {pretty(o.sentAt.slice(0, 10))} · waiting for the guest · becomes credit in {o.hoursLeft} h</p>
            )}
            <p className="text-white/55">{o.allowed ? `Options: ${o.allowed.map((a: string) => CHOICE_LABEL[a]).join(' · ')}` : o.reason === 'date_proposal' ? 'New date proposed' : 'Not enough guests — options sent'}{o.proposed ? ` · suggested ${pretty(o.proposed.date)}` : ''}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              {o.status === 'chosen' && b.eventId && <Link href={`/dashboard?night=${o.eventId}&tab=plan`} className={`${btn} bg-emerald-600`}>Approve on the night →</Link>}
              <button className={`${btn} border border-white/15`} onClick={() => navigator.clipboard?.writeText(o.link)}>Copy link</button>
              <button disabled={busy} className={`${btn} border border-white/15 text-white/70`} onClick={withdraw}>Withdraw link</button>
            </div>
          </div>
        ) : d.lastOption ? (
          <p className="mt-2 text-sm text-emerald-200">✓ {RESOLVED[d.lastOption.resolution] ?? 'Settled'} {d.lastOption.at ? `on ${pretty(d.lastOption.at.slice(0, 10))}` : ''} <span className="text-white/50">({(d.lastOption.by ?? '').replace(/^by /, '')})</span></p>
        ) : !up && (
          <p className="mt-2 text-sm text-white/55">{ota ? `Nothing sent from here. OTA guests are messaged in the ${b.sourceLabel} inbox.` : 'Nothing sent to the guest yet.'}</p>
        )}
      </section>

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
          <button disabled={busy} onClick={async () => { const j = await post({ action: 'refund_done' }); if (j) { setDone('Marked as refunded.'); load() } }} className={`${btn} mt-3 bg-emerald-600`}>Refund done</button>
        </div>
      )}

      {!d.active ? (
        !d.refundOwed && <p className={`${card} mt-4 text-sm text-white/60`}>This booking isn’t active any more, so there’s nothing to change.</p>
      ) : (
        <>
          <div role="tablist" className="mt-6 grid grid-cols-2 gap-1 rounded-xl bg-white/[0.05] p-1">
            {([['choose', 'Let the guest choose', 'Send one link'], ['do', 'Do it for the guest', 'They already agreed']] as const).map(([k, t, h]) => (
              <button key={k} role="tab" aria-selected={path === k} onClick={() => { setPath(k); setError(''); setDone('') }}
                className={`rounded-lg px-3 py-2 text-left ${path === k ? 'bg-accent-primary text-white' : 'text-white/70'}`}>
                <span className="block text-sm font-semibold">{t}</span><span className="block text-xs opacity-75">{h}</span>
              </button>
            ))}
          </div>

          {path === 'choose' && (
            <section className={`${card} mt-3 space-y-4`}>
              {o && <p className="rounded-lg bg-amber-400/10 p-3 text-sm text-amber-100">A link is already open. Withdraw it above before sending a new one.</p>}
              <div>
                <p className="text-sm font-semibold">1. What may the guest pick?</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(['refund', 'credit', 'move'] as const).map((c) => {
                    const off = ota && c === 'credit'
                    const on = allowed.includes(c) && !off
                    return <button key={c} disabled={off} onClick={() => toggle(c)} title={off ? `The money stays with ${b.sourceLabel}` : undefined}
                      className={`${pill} ${on ? 'border-emerald-400/70 bg-emerald-500/15 text-white' : 'border-white/15 text-white/60'} disabled:opacity-35`}>{on ? '✓ ' : ''}{CHOICE_LABEL[c]}</button>
                  })}
                </div>
                {ota && <p className="mt-1 text-xs text-white/45">Credit isn’t possible for {b.sourceLabel} bookings.</p>}
              </div>
              {allowed.includes('move') && (
                <div>
                  <p className="text-sm font-semibold">2. Suggest a night {ota ? '' : <span className="font-normal text-white/50">(optional — or let them pick any night on sale)</span>}</p>
                  <NightCalendar dates={futureDates} today={d.today} current={b.eventDate} picked={suggest} onPick={(k) => setSuggest(k === suggest ? '' : k)} />
                  {suggested && <p className="mt-2 text-sm text-white/80">Suggesting <b>{pretty(suggested.date)} · {suggested.nightName}</b>
                    <span className="text-white/50"> — {suggested.kind === 'weekend' ? 'no night yet; it waits for you if they pick it' : suggested.full ? 'full: it waits for you if they pick it' : suggested.on ? 'on sale: they’re moved straight away if they pick it' : 'off sale: it waits for you if they pick it'}</span>
                    <button onClick={() => setSuggest('')} className="ml-2 text-xs text-white/50 underline">clear</button>
                    {!ota && suggested.pay > 0 && <span className="mt-2 block rounded-lg border border-amber-300/40 bg-amber-400/10 p-3 text-amber-100">Costs <b>{baht(suggested.pay)}</b> more. The guest sees this and pays it before they’re moved.</span>}
                    {!ota && suggested.credit > 0 && <span className="mt-2 block rounded-lg border border-emerald-400/40 bg-emerald-500/10 p-3 text-emerald-100">Costs <b>{baht(suggested.credit)}</b> less. The guest keeps the rest as credit.</span>}</p>}
                </div>
              )}
              <div>
                <p className="text-sm font-semibold">{allowed.includes('move') ? '3' : '2'}. Message <span className="font-normal text-white/50">(optional)</span></p>
                <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={2} maxLength={1000} placeholder="e.g. Sorry, we need to move this night because…"
                  className="mt-2 w-full rounded-lg border border-white/15 bg-transparent px-3 py-2 text-sm" />
              </div>
              <div className="rounded-lg bg-white/[0.04] p-3 text-xs text-white/55">
                {ota ? `Writes a message for the ${b.sourceLabel} inbox. Nothing changes until the guest answers.`
                  : 'Credit is done at once. A night on sale with seats moves them at once: a dearer night after they pay the difference, a cheaper one with the rest kept as credit. A refund, or a night that is off or full, waits for you. No answer in 48 h → credit.'}
              </div>
              <button disabled={busy || !!o || !allowed.filter((a) => !(ota && a === 'credit')).length || (!ota && !b.email)} onClick={sendChoice} className={`${btn} w-full bg-accent-primary py-3`}>
                {ota ? 'Write the message' : b.email ? 'Send link to guest' : 'No email on file — use “Do it for the guest”'}
              </button>
            </section>
          )}

          {path === 'do' && (
            <section className={`${card} mt-3 space-y-4`}>
              <div className="flex flex-wrap gap-2">
                {([['move', 'Move'], ['refund', ota ? 'Refund owed' : 'Refund'], ['credit', 'Save as credit']] as const).map(([k, t]) => {
                  const off = k === 'credit' && (ota || !d.canCredit)
                  return <button key={k} disabled={off} onClick={() => setDoAction(k)} title={off && ota ? `The money stays with ${b.sourceLabel}` : undefined}
                    className={`${pill} ${doAction === k ? 'border-white/70 bg-white/10 text-white' : 'border-white/15 text-white/65'} disabled:opacity-35`}>{t}</button>
                })}
              </div>

              {doAction === 'move' && (
                <div>
                  <NightCalendar dates={d.dates} today={d.today} current={b.eventDate} picked={pick}
                    onPick={(k) => { setPick(k); setForce(!!dateFor(k)?.full) }} />
                  {picked && (
                    <p className="mt-2 text-sm text-white/80">
                      Moving to <b>{pretty(picked.date)} · {picked.nightName}</b>
                      {picked.kind === 'weekend' ? <span className="text-white/50"> — no night yet; it’s created OFF</span>
                        : <span className="text-white/50"> — {picked.on ? 'ON' : 'OFF'}{picked.seatsLeft != null ? `, ${Math.max(picked.seatsLeft, 0)} seat${picked.seatsLeft === 1 ? '' : 's'} left` : ''}</span>}
                      {picked.full && <span className="block text-amber-200">Full for {b.quantity} — “Allow even if full” is ticked for you.</span>}
                      {picked.past && <span className="block text-white/50">A past night — records where the guest actually came.</span>}
                    </p>
                  )}
                  <label className="mt-2 flex items-center gap-2 text-xs text-white/50"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> Allow even if the night is full</label>
                  {ota && <p className="mt-1 text-xs text-white/50">Change the date on {b.sourceLabel} too.</p>}
                  {diff > 0 && (
                    <div className="mt-4 space-y-3">
                      <div className="space-y-1 rounded-xl bg-white/[0.06] p-4 text-sm">
                        <p className="flex justify-between text-white/80"><span>{picked.nightName}, {b.quantity} guest{b.quantity === 1 ? '' : 's'}</span><span>{baht(picked.price * b.quantity)}</span></p>
                        <p className="flex justify-between text-white/80"><span>Already paid</span><span>−{baht(b.paid + b.creditUsed)}</span></p>
                        <p className="flex items-baseline justify-between border-t border-white/15 pt-2 font-semibold"><span>Difference</span><span className="text-xl">{baht(diff)}</span></p>
                      </div>
                      <div role="radiogroup" aria-label="Charge the difference?" className="space-y-2">
                        {([[true, 'Charge the difference', `They pay ${baht(diff)}, then they’re moved automatically`], [false, 'Move for free', 'No charge, moved straight away']] as const).map(([v, t, h]) => (
                          <button key={t} type="button" role="radio" aria-checked={charge === v} onClick={() => setCharge(v)}
                            className={`block w-full rounded-xl border-2 px-4 py-3 text-left ${charge === v ? 'border-accent-primary bg-accent-primary/15' : 'border-white/15'}`}>
                            <span className="block text-sm font-semibold">{t}</span><span className="block text-xs text-white/70">{h}</span>
                          </button>
                        ))}
                      </div>
                      {charge && (
                        <div>
                          <p className="text-sm font-semibold">Hold the seat until</p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {([['tomorrow', 'Tomorrow, 6 PM'], ['24h', '24 hours'], ['other', 'Other']] as const).map(([k, t]) => (
                              <button key={k} type="button" aria-pressed={when === k} onClick={() => setWhen(k)} className={`${pill} ${when === k ? 'border-emerald-400/70 bg-emerald-500/15 text-white' : 'border-white/15 text-white/65'}`}>{t}</button>
                            ))}
                          </div>
                          {when === 'other' && <input type="datetime-local" aria-label="Hold the seat until (Bangkok time)" value={other} onChange={(e) => setOther(e.target.value)} className="mt-2 rounded-lg border border-white/15 bg-transparent px-3 py-2 text-sm [color-scheme:dark]" />}
                          {deadlineISO(when, other) && <p className="mt-1 text-xs text-white/55">{bkk(deadlineISO(when, other)!)} (Bangkok time)</p>}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
              {doAction === 'refund' && (
                <div className="text-sm text-white/65">
                  {ota ? `Marks it “refund owed”. You refund on ${b.sourceLabel}; it stays on Mission Control until you tap Refund done.` : b.hasCard ? `Stripe refunds ${baht(b.paid)} to the card and the guest is emailed.` : 'No card payment on file: the booking is cancelled and you send the refund by hand.'}
                  {d.refundLocked && (
                    <label className="mt-2 flex items-center gap-2 text-amber-200">
                      <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} /> Same-day rule: non-refundable from 7 PM on the night. Override
                    </label>
                  )}
                </div>
              )}
              {doAction === 'credit' && <p className="text-sm text-white/65">Booking cancelled; {baht(b.paid)} kept as credit for 12 months, usable on any night. The guest is emailed and can still ask for a refund.</p>}

              {doAction !== 'credit' && (
                <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={2} maxLength={1000} placeholder="Note for the guest’s email (optional)"
                  className="w-full rounded-lg border border-white/15 bg-transparent px-3 py-2 text-sm" />
              )}
              <button disabled={busy || (doAction === 'move' && (!pick || (!!picked?.full && !force))) || (doAction === 'refund' && d.refundLocked && !override) || (doAction === 'credit' && (!d.canCredit || !b.email))}
                onClick={doAction === 'move' && diff > 0 && charge ? sendCharge : doIt} className={`${btn} w-full py-3 ${doAction === 'refund' ? 'bg-rose-600' : doAction === 'move' && picked ? 'bg-accent-primary' : 'bg-white/15'}`}>
                {doAction === 'move' ? (!picked ? 'Pick a night' : diff > 0 ? (charge ? `Send request for ${baht(diff)}` : `Move to ${pretty(picked.date)} for free`) : `Move to ${pretty(picked.date)}`) : doAction === 'refund' ? (ota ? 'Mark refund owed' : `Cancel & refund ${baht(b.paid)}`) : `Save ${baht(b.paid)} as credit`}
              </button>
              {o && <p className="text-xs text-white/50">Doing it here also closes the open link.</p>}
            </section>
          )}
        </>
      )}
    </div>
  )
}
