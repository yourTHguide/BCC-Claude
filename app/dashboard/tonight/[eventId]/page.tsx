'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import VanPanel from '@/app/dashboard/VanPanel'

// Tonight (ops Phase 3): the 7 PM go / no-go and the 8 PM checklist for one
// night. Money marked est. is an estimate (OTA payouts arrive at month end).

const baht = (n: number) => `฿${Math.round(n ?? 0).toLocaleString()}`
const card = 'rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5'
const section = 'mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/45'
const SOURCE: Record<string, string> = { website: 'Website', airbnb: 'Airbnb', getyourguide: 'GetYourGuide', viator: 'Viator', klook: 'Klook', direct: 'Direct' }
const label = (s: string) => SOURCE[s] ?? s
const est = (on: boolean) => (on ? <span className="ml-1 text-[10px] font-semibold uppercase tracking-wider text-amber-300/80">est.</span> : null)
function timeOf(iso: string) {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' })
}

export default function TonightPage({ params }: { params: { eventId: string } }) {
  const [d, setD] = useState<any>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const load = useCallback(async () => {
    const r = await fetch(`/api/admin/tonight/${params.eventId}`, { cache: 'no-store' }).catch(() => null)
    if (r?.ok) { setD(await r.json()); setError('') } else setError('Could not load tonight.')
  }, [params.eventId])
  useEffect(() => { load() }, [load])

  async function post(body: object) {
    setBusy(JSON.stringify(body))
    const r = await fetch(`/api/admin/tonight/${params.eventId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : { error: 'Connection problem.' }
    setBusy('')
    if (!r?.ok) setError(j.error || 'Could not save.')
    await load()
  }

  if (error && !d) return <div className="mx-auto max-w-4xl px-4 py-8 text-white/70">{error}</div>
  if (!d) return <div className="mx-auto max-w-4xl px-4 py-8 text-sm text-white/40">Loading tonight…</div>

  const m = d.money
  const left = d.checklist.filter((i: any) => !i.ok).length
  return (
    <div className="mx-auto max-w-4xl px-4 pb-16 pt-6 font-inter text-white sm:px-6">
      <Link href="/dashboard" className="text-xs text-white/50 hover:underline">← Mission Control</Link>
      <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-accent-primary">Tonight</p>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{d.night.nightName}</h1>
        <span className="text-sm text-white/50">
          {new Date(d.night.date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}
          {d.night.isOpen ? '' : ' · OFF'}
        </span>
      </div>
      {error && <p className="mt-2 text-sm text-rose-300">{error}</p>}

      {/* 7 PM decision */}
      <section className="mt-6">
        <h2 className={section}>7 PM decision</h2>
        <div className={card}>
          <div className="flex flex-wrap items-end gap-8">
            <div><div className="text-4xl font-semibold leading-none">{d.guests}</div><div className="mt-1 text-xs text-white/50">guests</div></div>
            <div><div className="text-4xl font-semibold leading-none">{baht(m.revenue)}{est(m.estimated)}</div><div className="mt-1 text-xs text-white/50">money in</div></div>
            <div><div className={`text-4xl font-semibold leading-none ${m.margin >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{baht(m.margin)}{est(m.estimated)}</div><div className="mt-1 text-xs text-white/50">after costs</div></div>
          </div>
          <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm">
            <b>Suggested:</b> {d.advice.text}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
            <div>
              <div className="mb-1 text-xs text-white/50">Money in</div>
              <div className="flex justify-between"><span>Website (paid)</span><span>{baht(m.website)}</span></div>
              {m.ota.map((o: any) => (
                <div key={o.source} className="flex justify-between" title={o.basis}>
                  <span>{label(o.source)} · {o.guests} guest{o.guests === 1 ? '' : 's'}</span><span>{baht(o.net)}{est(o.estimated)}</span>
                </div>
              ))}
              {m.ota.some((o: any) => o.estimated) && <div className="mt-1 text-xs text-white/40">OTA = what reaches you after platform fees, from past payouts.</div>}
            </div>
            <div>
              <div className="mb-1 text-xs text-white/50">Costs</div>
              <div className="flex justify-between"><span>Host{m.cost.host.estimated ? ' (usual fee)' : ''}</span><span>{baht(m.cost.host.amount)}{est(m.cost.host.estimated)}</span></div>
              <div className="flex justify-between"><span>Van, tickets, other{m.cost.other.estimated ? ' (usual night)' : ''}</span><span>{baht(m.cost.other.amount)}{est(m.cost.other.estimated)}</span></div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full border border-white/15 px-3 py-1">{d.quality.parties} part{d.quality.parties === 1 ? 'y' : 'ies'}</span>
            <span className="rounded-full border border-white/15 px-3 py-1">{d.quality.groups} group{d.quality.groups === 1 ? '' : 's'} · {d.quality.solos} solo</span>
            {d.quality.noShow.map((x: any) => <span key={x.source} className="rounded-full border border-white/15 px-3 py-1">{label(x.source)} no-shows {x.pct}%</span>)}
            {d.quality.expectedNoShows >= 1 && <span className="rounded-full border border-amber-300/40 px-3 py-1 text-amber-200">~{Math.round(d.quality.expectedNoShows)} may not show</span>}
          </div>
        </div>
        <div className="mt-4"><VanPanel eventId={params.eventId} /></div>
      </section>

      {/* 8 PM checklist */}
      <section className="mt-8">
        <h2 className={section}>8 PM checklist {left ? `· ${left} left` : '· done ✓'}</h2>
        <ul className={`${card} space-y-2 text-sm`}>
          {d.checklist.map((i: any) => (
            <li key={i.key} className="flex items-start gap-2">
              <span className={i.ok ? 'text-emerald-300' : 'text-amber-300'}>{i.ok ? '✓' : '○'}</span>
              <span><b className="font-medium">{i.label}</b>{i.detail ? <span className="text-white/50"> — {i.detail}</span> : null}</span>
            </li>
          ))}
          {d.checklist.some((i: any) => !i.ok && ['host', 'meetup', 'whatsapp'].includes(i.key)) && (
            <li className="pt-1 text-xs text-white/50">Host, meet-up and group link are set on the night in the <Link className="underline" href={`/dashboard?night=${d.night.id}&date=${d.night.date}`}>calendar</Link>.</li>
          )}
        </ul>
      </section>

      {/* Venues */}
      <section className="mt-8">
        <h2 className={section}>Tell the venues</h2>
        {d.venues.length === 0 ? (
          <div className={`${card} text-sm text-white/50`}>No route set for tonight. Add the venues on the night in the calendar.</div>
        ) : (
          <ul className="space-y-3">
            {d.venues.map((v: any, i: number) => (
              <li key={v.key} className={card}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-medium">{i + 1}. {v.venue}</div>
                  <div className="flex gap-1 text-xs">
                    {(['whatsapp', 'line'] as const).map((c) => (
                      <button key={c} disabled={!!busy} onClick={() => post({ action: 'venue_channel', venue: v.venue, channel: c })}
                        className={`rounded-full border px-3 py-1 ${v.channel === c ? 'border-accent-primary bg-accent-primary/20' : 'border-white/15 text-white/60'}`}>
                        {c === 'line' ? 'LINE' : 'WhatsApp'}
                      </button>
                    ))}
                  </div>
                </div>
                <pre className="mt-3 whitespace-pre-wrap rounded-xl bg-black/30 p-3 font-inter text-sm text-white/80">{v.message}</pre>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <a href={v.shareUrl} target="_blank" rel="noopener noreferrer"
                    className="rounded-lg px-4 py-2 text-sm font-semibold text-white"
                    style={{ background: v.channel === 'line' ? '#06C755' : '#25D366' }}>
                    Send on {v.channel === 'line' ? 'LINE' : 'WhatsApp'}
                  </a>
                  <button onClick={() => navigator.clipboard?.writeText(v.message)} className="rounded-lg border border-white/15 px-3 py-2 text-sm">Copy</button>
                  {v.sentAt ? (
                    <button disabled={!!busy} onClick={() => post({ action: 'venue_unsent', venueKey: v.key })} className="text-sm text-emerald-300">✓ Told at {timeOf(v.sentAt)} (undo)</button>
                  ) : (
                    <button disabled={!!busy} onClick={() => post({ action: 'venue_sent', venueKey: v.key, channel: v.channel })} className="rounded-lg border border-white/15 px-3 py-2 text-sm">Mark as told</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-white/40">The button opens {`WhatsApp / LINE`} with the message ready; pick the venue’s group and send, then tap Mark as told.</p>
      </section>
    </div>
  )
}
