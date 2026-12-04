'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'

// Host Academy (host app): home → section → lesson. ?s=<section> ?l=<lesson>
// ?preview=1 lets the owner see drafts. Content: lib/academy.ts.

const gradient = 'linear-gradient(135deg,#EA003A,#820065)'
const card = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '14px 16px', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.10)', background: 'rgba(255,255,255,0.04)', textDecoration: 'none', color: '#fff' } as const
const box = { borderRadius: '14px', border: '1px solid rgba(255,255,255,0.10)', background: 'rgba(255,255,255,0.04)' } as const

export default function AcademyPage() {
  const [d, setD] = useState<any>(null)
  const [q, setQ] = useState<{ s: string | null; l: string | null; k: string | null; preview: boolean }>({ s: null, l: null, k: null, preview: false })
  const [busy, setBusy] = useState(false)

  const read = () => {
    const p = new URLSearchParams(window.location.search)
    setQ({ s: p.get('s'), l: p.get('l'), k: p.get('k'), preview: p.get('preview') === '1' })
  }
  useEffect(() => { read(); window.addEventListener('popstate', read); return () => window.removeEventListener('popstate', read) }, [])
  const load = useCallback(() => {
    fetch(`/api/admin/academy${q.preview ? '?preview=1' : ''}`, { cache: 'no-store' }).then((r) => r.json()).then(setD).catch(() => setD({ error: true }))
  }, [q.preview])
  useEffect(load, [load])

  const go = (params: Record<string, string>) => {
    const p = new URLSearchParams({ ...params, ...(q.preview ? { preview: '1' } : {}) })
    const qs = p.toString()
    window.history.pushState(null, '', qs ? `?${qs}` : window.location.pathname)
    read(); window.scrollTo(0, 0)
  }

  const sections: any[] = d?.sections ?? []
  const section = sections.find((s) => s.id === q.s) ?? (q.k ? sections.find((s) => s.kind === q.k) : undefined)
  let lesson: any = null, lessonSection: any = null
  for (const s of sections) for (const l of s.lessons) if (l.id === q.l) { lesson = l; lessonSection = s }

  async function toggleDone(l: any) {
    setBusy(true)
    await fetch('/api/admin/academy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lessonId: l.id, done: !l.done }) }).catch(() => null)
    setBusy(false)
    if (!l.done) {
      // Next lesson in the same section, else back to the section.
      const list = lessonSection.lessons
      const next = list[list.findIndex((x: any) => x.id === l.id) + 1]
      load()
      if (next) go({ l: next.id }); else go({ s: lessonSection.id })
    } else load()
  }

  return (
    <main style={{ minHeight: '100vh', background: '#0D000A', color: '#fff', fontFamily: 'Inter, sans-serif', padding: '24px 20px 48px' }}>
      <div style={{ maxWidth: '480px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {q.preview && <p style={{ margin: 0, fontSize: '12px', color: '#FCD34D' }}>Preview — drafts shown. Hosts only see published lessons.</p>}

        {!lesson && !section && (
          <>
            <img src="/images/bcc-logo.png" alt="Bangkok Club Crawl" style={{ height: '46px', width: 'auto', alignSelf: 'flex-start' }} />
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <Link href="/dashboard/host" style={{ height: '36px', padding: '0 14px', display: 'inline-flex', alignItems: 'center', borderRadius: '999px', background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.8)', textDecoration: 'none', fontSize: '13px', fontWeight: 600 }}>My nights</Link>
              <span style={{ height: '36px', padding: '0 14px', display: 'inline-flex', alignItems: 'center', borderRadius: '999px', background: '#EA003A', fontSize: '13px', fontWeight: 600 }}>📚 Academy</span>
            </div>
            <div>
              <h1 style={{ margin: '0 0 4px', fontSize: '24px' }}>Host Academy</h1>
              <p style={{ margin: 0, fontSize: '14px', color: 'rgba(255,255,255,0.7)' }}>How we host at Bangkok Club Crawl.</p>
            </div>
            {!d && <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: '14px' }}>Loading…</p>}
            {d && d.training.total > 0 && (
              <div style={{ borderRadius: '16px', padding: '2px', background: gradient }}>
                <div style={{ borderRadius: '14px', background: '#1A0015', padding: '16px', display: 'flex', gap: '14px', alignItems: 'center' }}>
                  <div style={{ width: '64px', height: '64px', borderRadius: '50%', flexShrink: 0, background: `conic-gradient(#EA003A 0 ${Math.round((d.training.done / d.training.total) * 100)}%, rgba(255,255,255,0.1) 0 100%)`, display: 'grid', placeItems: 'center' }}>
                    <div style={{ width: '50px', height: '50px', borderRadius: '50%', background: '#1A0015', display: 'grid', placeItems: 'center', fontSize: '15px', fontWeight: 700 }}>{d.training.done}/{d.training.total}</div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
                    <b style={{ fontSize: '15px' }}>{d.training.done === d.training.total ? '✓ Training complete' : 'New host training'}</b>
                    <span style={{ fontSize: '13px', lineHeight: 1.45, color: 'rgba(255,255,255,0.72)' }}>{d.training.done === d.training.total ? 'You’ve finished every required lesson.' : `Finish the ${d.training.total} required lessons before your first night on your own.`}</span>
                    {d.training.next && <button onClick={() => go({ l: d.training.next.id })} style={{ background: 'none', border: 'none', padding: 0, color: '#fff', textAlign: 'left', fontSize: '13px', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'underline' }}>Continue: {d.training.next.title} ›</button>}
                  </div>
                </div>
              </div>
            )}
            {d && sections.length === 0 && <p style={{ ...box, padding: '16px', margin: 0, fontSize: '14px', color: 'rgba(255,255,255,0.7)' }}>Lessons are coming soon.</p>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {sections.map((s) => {
                const req = s.lessons.filter((l: any) => l.required)
                const label = s.kind === 'situations' ? `${s.lessons.length} cards` : s.kind === 'icebreakers' ? `${s.lessons.length} ideas` : s.kind === 'venues' ? `${s.lessons.length} venues` : req.length ? `${req.filter((l: any) => l.done).length} of ${req.length}` : `${s.lessons.length}`
                const allDone = req.length > 0 && req.every((l: any) => l.done)
                return (
                  <button key={s.id} onClick={() => go({ s: s.id })} style={{ ...card, width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', minWidth: 0 }}>
                      <b style={{ fontSize: '15px' }}>{s.emoji} {s.title}</b>
                      {s.blurb && <span style={{ fontSize: '13px', color: 'rgba(255,255,255,0.65)' }}>{s.blurb}</span>}
                    </div>
                    <span style={{ fontSize: '12px', whiteSpace: 'nowrap', color: allDone ? '#6EE7B7' : 'rgba(255,255,255,0.6)' }}>{allDone ? `✓ ${label}` : label}</span>
                  </button>
                )
              })}
            </div>
          </>
        )}

        {section && !lesson && (
          <>
            <button onClick={() => go({})} style={{ alignSelf: 'flex-start', background: 'none', border: 'none', padding: 0, color: 'rgba(255,255,255,0.75)', fontSize: '14px', cursor: 'pointer', fontFamily: 'inherit' }}>‹ Academy</button>
            <div>
              <h1 style={{ margin: '0 0 4px', fontSize: '24px' }}>{section.emoji} {section.title}</h1>
              {section.blurb && <p style={{ margin: 0, fontSize: '14px', color: 'rgba(255,255,255,0.7)' }}>{section.blurb}</p>}
            </div>
            {section.kind === 'icebreakers' ? section.lessons.map((l: any) => (
              <div key={l.id} style={{ ...box, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}><b style={{ fontSize: '15px' }}>{l.title}</b>{l.tag && <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.55)', whiteSpace: 'nowrap' }}>{l.tag}</span>}</div>
                {l.steps.map((s: string, i: number) => <p key={i} style={{ margin: 0, fontSize: '13px', lineHeight: 1.55, color: 'rgba(255,255,255,0.75)' }}>{s}</p>)}
                {!l.published && <span style={{ fontSize: '11px', color: '#FCD34D' }}>Draft</span>}
              </div>
            )) : section.lessons.map((l: any) => (
              <button key={l.id} onClick={() => go({ l: l.id })} style={{ ...card, width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', minWidth: 0 }}>
                  <b style={{ fontSize: '15px' }}>{l.title}</b>
                  <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.6)' }}>{[l.required ? 'Required' : null, l.embed || l.videoUrl ? '🎬 Video' : null, !l.published ? 'Draft' : null].filter(Boolean).join(' · ') || ' '}</span>
                </div>
                <span style={{ fontSize: '13px', color: l.done ? '#6EE7B7' : 'rgba(255,255,255,0.5)' }}>{l.done ? '✓' : '›'}</span>
              </button>
            ))}
          </>
        )}

        {lesson && (
          <>
            <button onClick={() => go({ s: lessonSection.id })} style={{ alignSelf: 'flex-start', background: 'none', border: 'none', padding: 0, color: 'rgba(255,255,255,0.75)', fontSize: '14px', cursor: 'pointer', fontFamily: 'inherit' }}>‹ {lessonSection.title}</button>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {(lesson.required || lessonSection.kind === 'situations') && (
                <span style={{ alignSelf: 'flex-start', fontSize: '11px', letterSpacing: '0.12em', textTransform: 'uppercase', fontWeight: 600, borderRadius: '999px', padding: '3px 10px',
                  color: lessonSection.kind === 'situations' ? '#FCA5A5' : '#FCD34D', border: `1px solid ${lessonSection.kind === 'situations' ? 'rgba(252,165,165,0.4)' : 'rgba(252,211,77,0.4)'}` }}>
                  {lessonSection.kind === 'situations' ? 'Situation' : 'Required'}
                </span>
              )}
              <h1 style={{ margin: 0, fontSize: '24px', lineHeight: 1.2 }}>{lesson.title}</h1>
            </div>
            {lesson.embed ? (
              <div style={{ position: 'relative', paddingTop: '56.25%', borderRadius: '14px', overflow: 'hidden', background: '#000' }}>
                <iframe src={lesson.embed} title={lesson.title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }} />
              </div>
            ) : lesson.videoUrl ? (
              <a href={lesson.videoUrl} target="_blank" rel="noopener noreferrer" style={{ ...card, justifyContent: 'center', fontWeight: 600 }}>🎬 Watch the video</a>
            ) : null}
            {lesson.steps.length > 0 && (
              <div style={lessonSection.kind === 'situations' ? { borderRadius: '14px', padding: '2px', background: gradient } : {}}>
                <div style={{ ...box, ...(lessonSection.kind === 'situations' ? { background: '#1A0015', border: 'none', borderRadius: '12px' } : {}), padding: '6px 16px' }}>
                  {lesson.steps.map((s: string, i: number) => (
                    <div key={i} style={{ display: 'flex', gap: '12px', padding: '12px 0', borderBottom: i < lesson.steps.length - 1 ? '1px solid rgba(255,255,255,0.07)' : 'none' }}>
                      <span style={{ width: '24px', height: '24px', borderRadius: '50%', background: '#EA003A', display: 'grid', placeItems: 'center', fontSize: '12px', fontWeight: 700, flexShrink: 0 }}>{i + 1}</span>
                      <span style={{ fontSize: '14px', lineHeight: 1.5 }}>{s}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {lesson.notes && (
              <div style={{ ...box, padding: '14px 16px' }}>
                {lessonSection.kind === 'situations' && <b style={{ display: 'block', fontSize: '14px', marginBottom: '6px' }}>Don’t</b>}
                <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.6, color: 'rgba(255,255,255,0.8)', whiteSpace: 'pre-wrap' }}>{lesson.notes}</p>
              </div>
            )}
            {lessonSection.kind === 'situations' && (
              <a href="https://wa.me/66660399569" style={{ height: '46px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '12px', background: '#25D366', color: '#062b14', textDecoration: 'none', fontSize: '14px', fontWeight: 700 }}>WhatsApp Guide</a>
            )}
            {lesson.published && lessonSection.kind === 'lessons' && (
              <button onClick={() => toggleDone(lesson)} disabled={busy}
                style={{ height: '52px', borderRadius: '12px', border: lesson.done ? '1px solid rgba(110,231,183,0.5)' : 'none', background: lesson.done ? 'transparent' : gradient, color: lesson.done ? '#6EE7B7' : '#fff', fontSize: '16px', fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>
                {lesson.done ? '✓ Done · tap to undo' : '✓ Mark as done · Next'}
              </button>
            )}
          </>
        )}
      </div>
    </main>
  )
}
