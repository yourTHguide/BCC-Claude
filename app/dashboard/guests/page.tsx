'use client'

import { useCallback, useEffect, useState } from 'react'

// Guests page: every booking of one night, with one next step each
// (lib/guestsBoard.ts). Website guests get the meet-up email; OTA guests check
// in online, then get the WhatsApp group.

const todayBkk = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10)
const pretty = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const SOURCE: Record<string, string> = { website: 'Website', airbnb: 'Airbnb', getyourguide: 'GetYourGuide', gyg: 'GetYourGuide', viator: 'Viator', klook: 'Klook' }
type Filter = 'all' | 'todo' | 'notin' | 'arrived'

const green = 'rounded-lg bg-[#25D366] px-3 py-2 text-sm font-semibold text-[#062b14]'
const red = 'rounded-lg bg-accent-primary px-3 py-2 text-sm font-semibold text-white disabled:opacity-50'
const ghost = 'rounded-lg border border-white/25 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50'
const field = 'h-10 w-full rounded-lg border border-white/20 bg-transparent px-3 text-sm text-white'
const tag = (c: 'ok' | 'wait' | 'bad') => `inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${c === 'ok' ? 'bg-emerald-500/15 text-emerald-300' : c === 'wait' ? 'bg-amber-400/15 text-amber-200' : 'bg-rose-500/15 text-rose-300'}`

export default function GuestsPage() {
  const [date, setDate] = useState('')
  const [d, setD] = useState<any>(null)
  const [error, setError] = useState('')
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')
  const [pick, setPick] = useState<Record<string, string>>({})
  const [link, setLink] = useState('')
  const [meet, setMeet] = useState('')

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get('date')
    setDate(p && /^\d{4}-\d{2}-\d{2}$/.test(p) ? p : todayBkk())
  }, [])
  const load = useCallback(async () => {
    if (!date) return
    const r = await fetch(`/api/admin/guests?date=${date}`, { cache: 'no-store' }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : {}
    if (!r?.ok) return setError(j.error || 'Couldn’t load the guests. Try again.')
    setError(''); setD(j); setLink(j.night?.groupLink ?? ''); setMeet(j.night?.meetUp ?? '')
  }, [date])
  useEffect(() => { setD(null); setPick({}); load() }, [load])
  function go(next: string) { setNote(null); setDate(next); window.history.replaceState(null, '', `/dashboard/guests?date=${next}`) }

  async function call(key: string, url: string, method: string, body: object, ok: string) {
    setBusy(key); setNote(null)
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : { error: 'Connection problem. Try again.' }
    setBusy('')
    setNote(r?.ok ? { ok: true, text: ok } : { ok: false, text: (j.missing ?? [j.error || 'That didn’t work. Try again.']).join(' · ') })
    await load()
  }
  const join = (id: string, body: object, ok: string) => call(id, '/api/admin/night-joins', 'POST', { id, ...body }, ok)
  const arrive = (r: any, n: number | 'no_show') => call(r.id, '/api/update-attendance', 'POST', { table: r.table, id: r.id, ...(n === 'no_show' ? { status: 'no_show' } : { status: n ? 'checked_in' : 'expected', arrived: n }) }, n === 'no_show' ? `${r.name} marked no-show.` : `${r.name}: ${n} of ${r.quantity} arrived.`)
  function email(rows: any[]) {
    if (!confirm(`Email the meeting point and group link to ${rows.length === 1 ? `${rows[0].name}` : `${rows.length} website bookings`}?`)) return
    call('email', '/api/send-confirmed-meetup', 'POST', { eventId: d.night.id, mode: 'guests', guests: rows.map((r) => ({ table: r.table, id: r.id })) }, rows.length === 1 ? `Emailed ${rows[0].name}.` : `Emailed ${rows.length} bookings.`)
  }

  const night = d?.night
  // Arrival buttons from 6 PM on the night (and after), so the day stays for preparing.
  const live = !!d && (d.date < d.today || (d.date === d.today && new Date(Date.now() + 7 * 3600_000).getUTCHours() >= 18))
  const canEmail = !!(night?.confirmed && night.groupLink && night.meetUp)
  const rows: any[] = d?.rows ?? []
  const toEmail = rows.filter((r) => r.step === 'email' && r.email)
  const is: Record<Filter, (r: any) => boolean> = { all: () => true, todo: (r) => r.step !== 'done', notin: (r) => r.step === 'remind', arrived: (r) => r.arrived > 0 }
  const needle = q.trim().toLowerCase()
  const shown = rows.filter((r) => is[filter](r) && (!needle || [r.name, ...r.people.map((p: any) => p.name)].some((x: string) => x.toLowerCase().includes(needle))))
  const chip = (f: Filter, label: string) => <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)} className={`rounded-full border px-3 py-1.5 text-sm ${filter === f ? 'border-accent-primary bg-accent-primary/20 font-semibold' : 'border-white/20'}`}>{label}</button>
  const send = (p: any, label: string) => p.waUrl
    ? <a key={p.id} href={p.waUrl} target="_blank" rel="noopener noreferrer" onClick={() => join(p.id, { action: 'sent' }, `Marked ${p.name} as sent.`)} className={green}>{label}</a>
    : <span key={p.id} className="text-sm text-amber-200">Add the group link first</span>

  return (
    <div className="min-h-screen bg-bg-primary px-4 py-6 font-inter text-white">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">Guests</h1>
          {date && <div className="flex items-center gap-2">
            <button aria-label="Day before" className={ghost} onClick={() => go(addDays(date, -1))}>‹</button>
            <input type="date" aria-label="Date" value={date} onChange={(e) => e.target.value && go(e.target.value)} className="h-10 rounded-lg border border-white/20 bg-transparent px-3 text-sm [color-scheme:dark]" />
            <button aria-label="Day after" className={ghost} onClick={() => go(addDays(date, 1))}>›</button>
            {date !== todayBkk() && <button className={ghost} onClick={() => go(todayBkk())}>Today</button>}
          </div>}
        </div>

        {note && <p role="status" className={`rounded-lg border p-3 text-sm ${note.ok ? 'border-emerald-400/40 bg-emerald-500/10' : 'border-rose-400/40 bg-rose-500/10'}`}>{note.text}</p>}
        {error && <p role="alert" className="text-rose-300">{error} <button className="underline" onClick={load}>Reload</button></p>}
        {!d && !error && <p>Loading…</p>}
        {d && !night && <p className="rounded-xl border border-white/10 p-5">No Club Crawl night on {pretty(d.date)}.</p>}

        {d && night && (
          <>
            <section className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <div>
                <p className="text-lg font-semibold">{pretty(d.date)} · {night.name}</p>
                <p className="text-sm">{d.counts.bookings} bookings · {d.counts.guests} guests{live ? ` · ${d.counts.arrived} arrived` : ''}</p>
              </div>
              {([['WhatsApp group link', link, setLink, night.groupLink, 'whatsappGroupLink', 'https://chat.whatsapp.com/…'], ['Meeting point', meet, setMeet, night.meetUp, 'meetUpLocation', 'e.g. Don’t Open the Fridge']] as const).map(([label, value, set, saved, key, ph]) => (
                <form key={key} className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); call(key, `/api/admin/dashboard/events/${night.id}`, 'PATCH', { [key]: value.trim() || null }, `${label} saved.`) }}>
                  <label className="min-w-0 flex-1 text-sm">{label} {saved ? <span className={tag('ok')}>✓ Set</span> : <span className={tag('wait')}>Missing</span>}
                    <input value={value} onChange={(e) => set(e.target.value)} placeholder={ph} className={`${field} mt-1`} />
                  </label>
                  {value.trim() !== (saved ?? '').trim() && <button className={red} disabled={busy === key}>Save</button>}
                </form>
              ))}
              {!night.confirmed && rows.length > 0 && <p className="text-sm text-amber-200">This night isn’t confirmed yet. <a className="underline" href={`/dashboard?night=${night.id}&date=${d.date}`}>Confirm it</a> to send emails.</p>}
              {toEmail.length > 1 && canEmail && <button className={red} disabled={busy === 'email'} onClick={() => email(toEmail)}>{busy === 'email' ? 'Sending…' : `Email ${toEmail.length} website bookings`}</button>}
            </section>

            {d.unknown.length > 0 && (
              <section className="rounded-2xl border border-amber-300/40 bg-amber-400/[0.06] p-4">
                <h2 className="font-semibold">Who is this? ({d.unknown.length})</h2>
                {d.unknown.map((p: any) => (
                  <div key={p.id} className="mt-3 border-t border-white/10 pt-3 text-sm">
                    <p><b>{p.name}</b> · {p.phone}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <select aria-label={`Booking for ${p.name}`} value={pick[p.id] ?? ''} onChange={(e) => setPick((s) => ({ ...s, [p.id]: e.target.value }))} className="h-10 min-w-0 max-w-full flex-1 rounded-lg border border-white/20 bg-[#1A0015] px-2 text-sm">
                        <option value="">Choose their booking</option>
                        {d.candidates.map((c: any) => <option key={c.id} value={`${c.kind}:${c.id}:${c.name}`}>{c.name}</option>)}
                        <option value="owner::">I know them, no booking listed</option>
                      </select>
                      <button className={red} disabled={!!busy || !pick[p.id]} onClick={() => { const [kind, id, ...n] = pick[p.id].split(':'); join(p.id, { action: 'match', kind, bookingId: id || undefined, name: n.join(':') || undefined }, `${p.name} matched.`) }}>Match</button>
                      <button className={ghost} disabled={!!busy} onClick={() => confirm(`Ignore ${p.name}? They won’t get the group link.`) && join(p.id, { action: 'ignore' }, `${p.name} ignored.`)}>Ignore</button>
                    </div>
                  </div>
                ))}
              </section>
            )}

            {d.cancelled.length > 0 && (
              <section className="rounded-2xl border border-rose-400/40 bg-rose-500/[0.06] p-4 text-sm">
                <h2 className="text-base font-semibold">Cancelled or moved after check-in ({d.cancelled.length})</h2>
                {d.cancelled.map((p: any) => <p key={p.id} className="mt-2"><b>{p.name}</b> · {p.phone}{p.sentAt || p.joinedAt ? ' · has the link: remove from the group' : ''}</p>)}
              </section>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {chip('all', `All ${rows.length}`)}{chip('todo', `To do ${rows.filter(is.todo).length}`)}{chip('notin', `Not checked in ${rows.filter(is.notin).length}`)}{live && chip('arrived', `Arrived ${rows.filter(is.arrived).length}`)}
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a name" aria-label="Search a name" className="h-9 min-w-[140px] flex-1 rounded-full border border-white/20 bg-transparent px-3 text-sm" />
            </div>

            <ul className="divide-y divide-white/10 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
              {shown.length === 0 && <li className="p-5 text-center text-sm">{rows.length === 0 ? 'No bookings yet.' : filter === 'todo' && !needle ? 'All done 🎉' : 'Nobody here.'}</li>}
              {shown.map((r) => {
                const waiting = r.people.filter((p: any) => !p.sentAt && !p.joinedAt)
                return (
                  <li key={`${r.table}:${r.id}`} className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <a href={`/dashboard/booking/${r.table}/${r.id}`} className="font-semibold hover:underline">{r.name}</a>
                      <span className="text-sm"> · {r.quantity} guest{r.quantity === 1 ? '' : 's'} · {SOURCE[r.source] ?? r.source}</span>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {r.table === 'bookings'
                          ? <span className={tag(r.emailSentAt ? 'ok' : r.email ? 'wait' : 'bad')}>{r.emailSentAt ? '✓ Emailed' : r.email ? 'Email not sent' : 'No email'}</span>
                          : r.people.length === 0 && <span className={tag('wait')}>Not checked in</span>}
                        {r.people.map((p: any) => <span key={p.id} className={tag(p.sentAt || p.joinedAt || r.table === 'bookings' ? 'ok' : 'wait')}>{r.people.length > 1 || p.name.toLowerCase() !== r.name.toLowerCase() ? `${p.name}: ` : ''}{p.joinedAt ? '✓ tapped Join' : p.sentAt ? '✓ link sent' : 'checked in'}</span>)}
                        {r.attendance === 'no_show' && <span className={tag('bad')}>No-show</span>}
                        {r.arrived > 0 && <span className={tag('ok')}>✓ {r.quantity > 1 ? `${r.arrived} of ${r.quantity} arrived` : 'Arrived'}</span>}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {r.step === 'email' && !r.email && r.waUrl && <a href={r.waUrl} target="_blank" rel="noopener noreferrer" className={green}>WhatsApp</a>}
                      {r.step === 'email' && r.email && (canEmail ? <button className={live ? ghost : red} disabled={busy === 'email'} onClick={() => email([r])}>Send email</button> : <span className="text-sm text-amber-200">{!night.groupLink || !night.meetUp ? 'Add link and meeting point' : 'Confirm the night'}</span>)}
                      {r.step === 'remind' && (r.remind.url
                        ? <a href={r.remind.url} target="_blank" rel="noopener noreferrer" className={green}>Remind</a>
                        : <button className={ghost} onClick={async () => { try { await navigator.clipboard.writeText(r.remind.text); setNote({ ok: true, text: `Message copied. Paste it to ${r.name} in ${SOURCE[r.source] ?? r.source}.` }) } catch { setNote({ ok: false, text: 'Couldn’t copy. Try again.' }) } }}>Copy reminder</button>)}
                      {r.step === 'send' && waiting.map((p: any) => send(p, waiting.length > 1 ? `Send to ${p.name.split(' ')[0]}` : 'Send link'))}
                      {live && r.arrived < r.quantity && r.attendance !== 'no_show' && (
                        <>
                          {r.quantity > 1 && <button className={ghost} disabled={busy === r.id} onClick={() => arrive(r, r.arrived + 1)}>+1</button>}
                          <button className={red} disabled={busy === r.id} onClick={() => arrive(r, r.quantity)}>{r.quantity > 1 ? `All ${r.quantity} arrived` : 'Arrived'}</button>
                          {r.arrived === 0 && <button className={ghost} disabled={busy === r.id} onClick={() => confirm(`Mark ${r.name} as a no-show?`) && arrive(r, 'no_show')}>No-show</button>}
                        </>
                      )}
                      {live && (r.arrived > 0 || r.attendance === 'no_show') && <button className="text-sm underline" disabled={busy === r.id} onClick={() => arrive(r, 0)}>Undo</button>}
                    </div>
                  </li>
                )
              })}
            </ul>

            {d.extra.length > 0 && (
              <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm">
                <h2 className="text-base font-semibold">Added by you, no booking ({d.extra.length})</h2>
                {d.extra.map((p: any) => <div key={p.id} className="mt-3 flex items-center justify-between gap-3"><span><b>{p.name}</b> · {p.phone}</span>{p.sentAt || p.joinedAt ? <span className={tag('ok')}>✓ {p.joinedAt ? 'tapped Join' : 'link sent'}</span> : send(p, 'Send link')}</div>)}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}
