'use client'

import { useCallback, useEffect, useState } from 'react'

// Owner: write, order and publish Host Academy lessons; see who has finished
// the required ones. Hosts see published lessons at /dashboard/host/academy.

const empty = { id: '', sectionId: '', title: '', videoUrl: '', steps: '', notes: '', tag: '', required: false, published: false }
const KIND_HINT: Record<string, { steps: string; notes: string }> = {
  lessons: { steps: 'Steps (one per line — shown as a numbered list)', notes: 'Notes (optional)' },
  situations: { steps: 'What to do (one step per line)', notes: '“Don’t” box (optional)' },
  icebreakers: { steps: 'How to play', notes: 'Notes (optional)' },
  venues: { steps: 'Key points (one per line: door contact, entry rules, timing…)', notes: 'Notes (optional)' },
}

export default function AcademyAdminPage() {
  const [d, setD] = useState<any>(null)
  const [tab, setTab] = useState<'lessons' | 'progress'>('lessons')
  const [f, setF] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  const load = useCallback(() => {
    fetch('/api/admin/academy/manage', { cache: 'no-store' }).then((r) => r.json()).then(setD).catch(() => setD({ error: true }))
  }, [])
  useEffect(load, [load])

  async function post(body: object, ok: string) {
    setBusy(true); setNote('')
    const r = await fetch('/api/admin/academy/manage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
    const j = await r?.json().catch(() => ({}))
    setBusy(false)
    setNote(r?.ok ? ok : j?.error || 'Failed.')
    if (r?.ok && j?.id && f) setF({ ...f, id: j.id })
    load()
    return r?.ok
  }
  const edit = (l: any) => setF({ id: l.id, sectionId: l.section_id, title: l.title ?? '', videoUrl: l.video_url ?? '', steps: l.steps ?? '', notes: l.notes ?? '', tag: l.tag ?? '', required: !!l.required, published: !!l.published })
  const section = d?.sections?.find((s: any) => s.id === f?.sectionId)
  const hint = KIND_HINT[section?.kind ?? 'lessons']
  const input = 'h-10 rounded-lg border border-white/15 bg-white/[0.06] px-3 text-[15px] text-white'

  return (
    <div className="min-h-screen bg-bg-primary px-4 py-6 font-inter text-white">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">📚 Host Academy</h1>
            <p className="text-sm text-white/60">Training and on-the-night help in the host app. Hosts only see <b>published</b> lessons.</p>
          </div>
          <div className="flex gap-2">
            {(['lessons', 'progress'] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)} className={`h-9 rounded-lg px-3 text-sm font-semibold ${tab === t ? 'bg-accent-primary' : 'border border-white/15'}`}>{t === 'lessons' ? 'Lessons' : 'Training progress'}</button>
            ))}
            <a href="/dashboard/host/academy?preview=1" target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center rounded-lg border border-white/15 px-3 text-sm font-semibold">Preview as host ↗</a>
          </div>
        </div>
        {note && <p className="rounded border border-white/20 bg-white/5 p-2 text-sm">{note}</p>}
        {!d && <p className="text-white/50">Loading…</p>}

        {d && !d.error && tab === 'lessons' && (
          <div className="flex flex-wrap gap-5">
            <div className="min-w-0 flex-[1_1_340px] space-y-3">
              {d.sections.map((s: any) => (
                <div key={s.id} className="overflow-hidden rounded-xl border border-white/10">
                  <div className="flex items-center justify-between bg-white/[0.03] px-4 py-2">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/60">{s.emoji} {s.title}</span>
                    <button onClick={() => setF({ ...empty, sectionId: s.id })} className="text-xs font-semibold text-white/80 underline">+ Add</button>
                  </div>
                  {s.lessons.length === 0 && <p className="border-t border-white/5 px-4 py-2 text-sm text-white/40">Nothing yet.</p>}
                  {s.lessons.map((l: any, i: number) => (
                    <div key={l.id} className={`flex items-center justify-between gap-2 border-t border-white/5 px-4 py-2 text-sm ${f?.id === l.id ? 'bg-accent-primary/20' : ''}`}>
                      <button onClick={() => edit(l)} className="min-w-0 flex-1 truncate text-left">{l.title}</button>
                      <span className={`whitespace-nowrap text-xs ${l.published ? 'text-emerald-300' : 'text-white/45'}`}>{l.published ? (l.required ? 'Required' : 'Live') : 'Draft'}{l.video_url ? ' · 🎬' : ''}</span>
                      <span className="flex gap-1">
                        <button disabled={busy || i === 0} onClick={() => post({ action: 'move', id: l.id, dir: 'up' }, 'Moved.')} aria-label="Move up" className="px-1 text-white/60 disabled:opacity-20">▲</button>
                        <button disabled={busy || i === s.lessons.length - 1} onClick={() => post({ action: 'move', id: l.id, dir: 'down' }, 'Moved.')} aria-label="Move down" className="px-1 text-white/60 disabled:opacity-20">▼</button>
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>

            <div className="min-w-0 flex-[999_1_520px]">
              {!f ? (
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-sm text-white/60">Pick a lesson on the left to edit it, or tap <b>+ Add</b> in a section.</div>
              ) : (
                <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                  <div className="flex flex-wrap gap-3">
                    <label className="flex min-w-0 flex-[2_1_240px] flex-col gap-1 text-sm text-white/70">Title<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={120} className={input} /></label>
                    <label className="flex min-w-0 flex-[1_1_180px] flex-col gap-1 text-sm text-white/70">Section
                      <select value={f.sectionId} onChange={(e) => setF({ ...f, sectionId: e.target.value })} className={input}>
                        {d.sections.map((s: any) => <option key={s.id} value={s.id}>{s.title}</option>)}
                      </select>
                    </label>
                  </div>
                  {section?.kind === 'icebreakers' && <label className="flex flex-col gap-1 text-sm text-white/70">When · how long (e.g. First bar · 5 min)<input value={f.tag} onChange={(e) => setF({ ...f, tag: e.target.value })} maxLength={60} className={input} /></label>}
                  <label className="flex flex-col gap-1 text-sm text-white/70">Video link (YouTube, Vimeo or Google Drive — optional)<input value={f.videoUrl} onChange={(e) => setF({ ...f, videoUrl: e.target.value })} placeholder="https://youtu.be/…" className={input} /></label>
                  <label className="flex flex-col gap-1 text-sm text-white/70">{hint.steps}<textarea rows={7} value={f.steps} onChange={(e) => setF({ ...f, steps: e.target.value })} className="rounded-lg border border-white/15 bg-white/[0.06] px-3 py-2 text-[15px] leading-relaxed text-white" /></label>
                  <label className="flex flex-col gap-1 text-sm text-white/70">{hint.notes}<textarea rows={4} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} className="rounded-lg border border-white/15 bg-white/[0.06] px-3 py-2 text-[15px] text-white" /></label>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap gap-4 text-sm">
                      {(section?.kind ?? 'lessons') === 'lessons' && <label className="flex items-center gap-2"><input type="checkbox" checked={f.required} onChange={(e) => setF({ ...f, required: e.target.checked })} className="h-4 w-4" />Required for new hosts</label>}
                      <label className="flex items-center gap-2"><input type="checkbox" checked={f.published} onChange={(e) => setF({ ...f, published: e.target.checked })} className="h-4 w-4" />Published (hosts can see it)</label>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {f.id && <button disabled={busy} onClick={async () => { if (confirm(`Delete “${f.title}”?`) && await post({ action: 'delete', id: f.id }, 'Deleted.')) setF(null) }} className="h-10 rounded-lg border border-white/20 px-4 text-sm">Delete</button>}
                      {f.id && <a href={`/dashboard/host/academy?preview=1&l=${f.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center rounded-lg border border-white/20 px-4 text-sm">Preview ↗</a>}
                      <button disabled={busy || !f.title.trim()} onClick={() => post({ action: 'save', lesson: f }, f.published ? 'Saved — live for hosts.' : 'Saved as draft.')} className="h-10 rounded-lg bg-gradient-to-br from-[#EA003A] to-[#820065] px-5 text-sm font-semibold disabled:opacity-40">Save</button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {d && !d.error && tab === 'progress' && (
          <div className="space-y-2">
            {d.progress.lessons.length === 0 ? (
              <p className="rounded-xl border border-white/10 bg-white/[0.03] p-5 text-sm text-white/60">No published required lessons yet. Tick “Required for new hosts” and “Published” on a lesson to track it here.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full min-w-[640px] border-collapse text-sm">
                  <thead><tr className="bg-white/[0.04] text-left text-white/65">
                    <th className="px-4 py-2 font-semibold">Host</th>
                    {d.progress.lessons.map((l: any) => <th key={l.id} className="px-2 py-2 font-semibold">{l.title}</th>)}
                    <th className="px-4 py-2 font-semibold">Status</th>
                  </tr></thead>
                  <tbody>
                    {d.progress.hosts.map((h: any) => {
                      const n = h.done.length, total = d.progress.lessons.length
                      return (
                        <tr key={h.name} className="border-t border-white/5">
                          <td className="px-4 py-3 font-semibold">{h.name}</td>
                          {d.progress.lessons.map((l: any) => <td key={l.id} className={`px-2 py-3 ${h.done.includes(l.id) ? 'text-emerald-300' : 'text-white/30'}`}>{h.done.includes(l.id) ? '✓' : '—'}</td>)}
                          <td className="px-4 py-3"><span className={`rounded-full px-3 py-1 text-xs font-semibold ${n === total ? 'bg-emerald-400/15 text-emerald-300' : n === 0 ? 'bg-red-300/15 text-red-300' : 'bg-amber-300/15 text-amber-300'}`}>{n === total ? 'Ready' : n === 0 ? 'Not started' : `${n} of ${total}`}</span></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs text-white/45">“Ready” means every required lesson is done — you still decide when someone hosts alone.</p>
          </div>
        )}
      </div>
    </div>
  )
}
