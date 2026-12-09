'use client'

import { useMemo, useState } from 'react'

// Owner's night picker for Change booking (9 Dec 2026): a month calendar of
// every Club Crawl night — today, full nights and nights still OFF included —
// with the seats left. Full nights can still be picked (the move is then
// forced). Fri/Sat with no night yet show "+" and are created OFF when used.

export interface PickDate {
  date: string; eventId: string | null; nightName: string; kind: 'night' | 'weekend'
  on: boolean; capacity: number | null; seatsLeft: number | null; full: boolean; past: boolean
}
export const keyOf = (x: PickDate) => x.eventId ?? `new:${x.date}`

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const ym = (d: string) => d.slice(0, 7)
function shiftMonth(m: string, n: number) {
  const [y, mo] = m.split('-').map(Number)
  const t = new Date(Date.UTC(y, mo - 1 + n, 1))
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`
}

export default function NightCalendar({ dates, today, current, picked, onPick }: {
  dates: PickDate[]; today: string; current: string; picked: string; onPick: (k: string) => void
}) {
  const [month, setMonth] = useState(ym(today))
  const byDay = useMemo(() => {
    const m = new Map<string, PickDate[]>()
    for (const x of dates) m.set(x.date, [...(m.get(x.date) ?? []), x])
    return m
  }, [dates])
  const months = useMemo(() => Array.from(new Set(dates.map((x) => ym(x.date)))).sort(), [dates])
  const [y, mo] = month.split('-').map(Number)
  const first = new Date(Date.UTC(y, mo - 1, 1))
  const lead = (first.getUTCDay() + 6) % 7
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)]
  while (cells.length % 7) cells.push(null)
  const label = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  const canBack = months.length && month > months[0], canNext = months.length && month < months[months.length - 1]

  return (
    <div className="mt-3">
      <div className="mb-2 flex items-center justify-between">
        <button type="button" disabled={!canBack} onClick={() => setMonth(shiftMonth(month, -1))} className="rounded-lg border border-white/15 px-3 py-1 text-sm disabled:opacity-30" aria-label="Previous month">‹</button>
        <b className="text-sm">{label}</b>
        <button type="button" disabled={!canNext} onClick={() => setMonth(shiftMonth(month, 1))} className="rounded-lg border border-white/15 px-3 py-1 text-sm disabled:opacity-30" aria-label="Next month">›</button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] uppercase tracking-wider text-white/40">{WEEK.map((w) => <div key={w}>{w}</div>)}</div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((d, i) => {
          if (!d) return <div key={i} />
          const opts = byDay.get(d) ?? []
          const day = Number(d.slice(8))
          const isToday = d === today, isCurrent = d === current
          if (!opts.length) {
            return (
              <div key={d} className={`flex h-14 flex-col items-center justify-center rounded-lg text-xs ${isCurrent ? 'border border-sky-300/50 text-sky-200' : 'text-white/25'}`}>
                <span className={isToday ? 'font-bold text-white' : ''}>{day}</span>
                {isCurrent && <span className="text-[9px]">booked</span>}
              </div>
            )
          }
          return (
            <div key={d} className="flex flex-col gap-0.5">
              {opts.map((x) => {
                const k = keyOf(x), sel = picked === k
                const tone = x.kind === 'weekend' ? 'border-dashed border-white/20 text-white/60'
                  : x.full ? 'border-amber-400/50 bg-amber-400/10 text-amber-100'
                    : x.on ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-100'
                      : 'border-white/20 text-white/70'
                const sub = x.kind === 'weekend' ? '+ new' : x.seatsLeft == null ? (x.on ? 'on' : 'off') : x.full ? `full · ${Math.max(x.seatsLeft, 0)} left` : `${x.seatsLeft} left`
                return (
                  <button key={k} type="button" onClick={() => onPick(k)} title={`${x.nightName}${x.on ? '' : x.kind === 'night' ? ' (OFF)' : ''}`}
                    className={`flex min-h-14 flex-col items-center justify-center rounded-lg border px-0.5 py-1 text-xs leading-tight ${tone} ${sel ? 'ring-2 ring-[#EA003A]' : ''} ${x.past ? 'opacity-60' : ''}`}>
                    <span className={isToday ? 'font-bold underline' : 'font-semibold'}>{day}{isToday ? ' · today' : ''}</span>
                    <span className="text-[9px]">{sub}</span>
                  </button>
                )
              })}
            </div>
          )
        })}
      </div>
      <p className="mt-2 text-[11px] text-white/45">
        <span className="text-emerald-300">■</span> on, room · <span className="text-amber-300">■</span> full (you can still move) · <span className="text-white/60">□</span> night OFF · <span className="text-white/50">+ new</span> Fri/Sat, created OFF when used · faded = past
      </p>
    </div>
  )
}
