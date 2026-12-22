'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import OperationsSheet, { type OperationsPalette } from '@/components/operations/OperationsSheet'
import MeetupSender, { type MeetupPalette, type MeetupGuest } from '@/components/operations/MeetupSender'
import { peopleHere } from '@/lib/arrivals'
import { AnswersCard, Chip, attendanceOf, useReview, reportsIn, ReviewTab } from './panelParts'
import { shortDate, type Answer } from '@/lib/nightAnswerFlags'
import { bangkokNow } from '@/lib/bookingAvailability'
import OtaImport from '@/components/operations/OtaImport'
import BookingsTab from './BookingsTab'
import AddNightPanel, { OnSaleToggle } from './AddNightPanel'
import VanPanel from './VanPanel'
import MissionControl from './MissionControl'
import type { DoorGuest } from '@/lib/doorList'
import type { GuestContact } from '@/lib/guestContact'

const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December']
const DAY_LABELS = ['Mo','Tu','We','Th','Fr','Sa','Su']
const HOSTS = ['Guide','Ice','Boom','JJ']

const OPS_PALETTE: OperationsPalette = {
  text:'#fff', muted:'rgba(255,255,255,0.60)', faint:'rgba(255,255,255,0.38)',
  card:'rgba(255,255,255,0.04)', border:'rgba(255,255,255,0.08)', inputBg:'rgba(255,255,255,0.06)',
  accent:'#EA003A', accentText:'#fff', green:'#22c55e', amber:'#f59e0b', red:'#EA003A',
}

const MEETUP_PALETTE: MeetupPalette = {
  text:'#fff', muted:'rgba(255,255,255,0.55)', faint:'rgba(255,255,255,0.38)', border:'rgba(255,255,255,0.08)',
  rowBg:'rgba(255,255,255,0.03)', accent:'#EA003A', green:'#22c55e', amber:'#f59e0b', red:'#EA003A',
}
const VERDICT_REQUIRING_CONFIRM = ['Operation Confirmed','Cancelled / Rescheduled']
const PRE_CONFIRMATION_MESSAGE = "Quick update — we're close to confirming tonight's group. We'll make the final confirmation by 7 PM. If the group stays smaller, we'd like to check which option works best for you: reschedule or refund. If you prefer to reschedule, please send us your preferred alternative date."

// Host fee: flat 1500 for up to 5 show-up guests, +300 per guest beyond 5
function suggestedHostFee(showUpGuests: number): number {
  if (showUpGuests <= 5) return 1500
  return 1500 + (showUpGuests - 5) * 300
}

interface VenueRoute {
  venue1?: string
  venue2?: string
  venue3?: string
  venue4?: string
  backup?: string
  notes?: string
}

interface EventDate {
  id: string
  event_date: string
  night_slug: string
  night_name: string
  is_open: boolean
  host_assigned: string
  notes: string
  operation_verdict: string
  meet_up_location: string | null
  whatsapp_group_link: string | null
  venue_route: VenueRoute | null
  van_or_taxi_contact: string | null
  special_notes: string | null
  host_payment_status: string
  host_fee_final: number | null
  capacity?: number | null
  van_count?: number | null
}

interface Booking {
  id: string
  created_at: string
  night_name: string
  event_date: string
  guest_name: string
  guest_email: string
  guest_phone: string
  guest_whatsapp?: string | null
  night_phone?: string | null
  quantity: number
  total_paid: number
  promo_code: string
  source: string
  status: string
  attendance_status: string
  meetup_sent_at?: string | null
  notes?: string | null
  // Named guests (Single Meet Club); empty for bookings without them.
  booking_attendees?: { full_name: string; position: number }[]
  contact?: GuestContact
}

// "1. Ana, 2. Ben" — only for bookings with more than one named guest.
function attendeeLine(b: Booking): string | null {
  const names = [...(b.booking_attendees ?? [])].sort((x, y) => x.position - y.position).map(a => a.full_name)
  return names.length > 1 ? names.map((n, i) => `${i + 1}. ${n}`).join(', ') : null
}

interface OTABooking {
  id: string
  source: string
  guest_name: string
  guest_email?: string | null
  quantity: number
  total_paid: number
  attendance_status: string
  meetup_sent_at?: string | null
  booking_ref?: string | null
  contact?: GuestContact
}

// WhatsApp, email and online check-in for one booking (Bookings tab).
function ContactLine({ c }: { c?: GuestContact }) {
  const wa = c?.whatsapp ? c.whatsapp.replace(/[^0-9]/g, '') : ''
  const link = { color:'rgba(255,255,255,0.8)', textDecoration:'none' }
  const when = c?.checkin ? new Date(c.checkin.at).toLocaleDateString('en-GB', { day:'numeric', month:'short' }) : ''
  return (
    <div style={{ marginTop:'4px', display:'grid', gap:'3px', fontSize:'12px', minWidth:0 }}>
      <div style={{ display:'flex', gap:'6px', flexWrap:'wrap', alignItems:'center' }}>
        <span style={{ color:'rgba(255,255,255,0.45)', width:'64px' }}>WhatsApp</span>
        {wa ? <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" style={link}>{c!.whatsapp}</a> : <span style={{ color:'rgba(255,255,255,0.3)' }}>—</span>}
      </div>
      <div style={{ display:'flex', gap:'6px', alignItems:'center', minWidth:0 }}>
        <span style={{ color:'rgba(255,255,255,0.45)', width:'64px', flexShrink:0 }}>Email</span>
        {c?.email ? <a href={`mailto:${c.email}`} style={{ ...link, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{c.email}</a> : <span style={{ color:'rgba(255,255,255,0.3)' }}>—</span>}
      </div>
      <div>
        {c?.checkin
          ? <span title={c.checkin.name ? `Checked in as ${c.checkin.name}` : undefined} style={{ display:'inline-block', padding:'2px 8px', borderRadius:'999px', fontSize:'11px', fontWeight:600, background:'rgba(34,197,94,0.14)', color:'#4ade80' }}>✓ Checked in online · {when}</span>
          : <span style={{ display:'inline-block', padding:'2px 8px', borderRadius:'999px', fontSize:'11px', background:'rgba(255,255,255,0.06)', color:'rgba(255,255,255,0.5)' }}>Not checked in online yet</span>}
      </div>
    </div>
  )
}

function CheckinCount({ rows }: { rows: { contact?: GuestContact }[] }) {
  const done = rows.filter(r => r.contact?.checkin).length
  return <p style={{ fontSize:'12px', color: done === rows.length ? '#4ade80' : 'rgba(255,255,255,0.55)', margin:'0 0 12px' }}>Online check-in: {done} of {rows.length} booking{rows.length === 1 ? '' : 's'}</p>
}

interface CancelledRow { table: 'bookings' | 'ota_bookings'; id: string; name: string; quantity: number; source: string; totalPaid: number; label: string; ref: string | null; notes: string | null }

// Refunded / cancelled bookings: shown for the record, never counted.
function CancelledList({ rows }: { rows: CancelledRow[] }) {
  const [open, setOpen] = useState(false)
  if (!rows.length) return null
  const people = rows.reduce((n, r) => n + r.quantity, 0)
  return (
    <div style={{ marginTop:'4px', borderTop:'1px solid rgba(255,255,255,0.08)', paddingTop:'10px' }}>
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        style={{ width:'100%', minHeight:'36px', display:'flex', justifyContent:'space-between', alignItems:'center', background:'transparent', border:0, color:'rgba(255,255,255,0.7)', fontSize:'12px', fontWeight:600, cursor:'pointer', padding:0, fontFamily:'Inter, sans-serif' }}>
        <span>CANCELLED · {rows.length} booking{rows.length === 1 ? '' : 's'} ({people} guest{people === 1 ? '' : 's'}) · not counted</span>
        <span>{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && rows.map(r => (
        <div key={`${r.table}:${r.id}`} style={{ display:'flex', justifyContent:'space-between', gap:'8px', padding:'8px 0', borderTop:'1px solid rgba(255,255,255,0.05)', fontSize:'12px', color:'rgba(255,255,255,0.6)' }}>
          <div style={{ minWidth:0 }}>
            <p style={{ margin:0, fontSize:'13px', color:'rgba(255,255,255,0.75)', textDecoration:'line-through' }}>{r.name}</p>
            <p style={{ margin:'2px 0 0' }}>{r.source} · {r.quantity} ticket{r.quantity === 1 ? '' : 's'}{r.ref ? ` · ${r.ref}` : ''}</p>
            <span style={{ display:'inline-block', marginTop:'4px', padding:'2px 8px', borderRadius:'999px', fontSize:'11px', fontWeight:600, background:'rgba(234,0,58,0.14)', color:'#FDA4AF' }}>{r.label}</span>
          </div>
          <a href={`/dashboard/booking/${r.table}/${r.id}`} style={{ alignSelf:'center', color:'rgba(255,255,255,0.7)', fontSize:'12px' }}>Open</a>
        </div>
      ))}
    </div>
  )
}

// Attendance, date-change answer and "moved in" flags under a booking.
function BookingFlags({ b, here, answer, moved }: { b: any; here: number; answer?: Answer; moved?: string }) {
  const att = attendanceOf(b, here)
  return (
    <div style={{ display:'flex', gap:'6px', flexWrap:'wrap', marginTop:'6px' }}>
      <Chip text={att.text} tone={att.tone} />
      {answer && answer.state !== 'done' && <Chip text={answer.flag} tone={answer.tone} />}
      {moved && <Chip text={moved} tone="blue" />}
    </div>
  )
}

interface Expense {
  id: string
  category: string
  description: string
  amount: number
}

// ── Styles ─────────────────────────────────────────────────
const S = {
  page: { minHeight:'100vh', background:'#0D000A', fontFamily:'Inter, sans-serif', color:'#fff' } as React.CSSProperties,
  eyebrow: { fontWeight:600, fontSize:'10px', letterSpacing:'0.2em', textTransform:'uppercase' as const, color:'#EA003A' },
  card: { background:'rgba(255,255,255,0.04)', border:'1px solid rgba(255,255,255,0.08)', borderRadius:'12px', padding:'20px' } as React.CSSProperties,
  label: { fontWeight:600, fontSize:'10px', letterSpacing:'0.15em', textTransform:'uppercase' as const, color:'rgba(255,255,255,0.40)', marginBottom:'6px', display:'block' },
  input: { width:'100%', height:'40px', borderRadius:'8px', padding:'0 12px', background:'rgba(255,255,255,0.06)', border:'1px solid rgba(255,255,255,0.10)', color:'#fff', fontFamily:'Inter, sans-serif', fontSize:'14px', outline:'none' } as React.CSSProperties,
  btn: { height:'36px', padding:'0 16px', borderRadius:'8px', border:'none', cursor:'pointer', fontFamily:'Inter, sans-serif', fontWeight:600, fontSize:'13px' } as React.CSSProperties,
  btnRed: { background:'linear-gradient(135deg,#EA003A,#820065)', color:'#fff' } as React.CSSProperties,
  btnGhost: { background:'rgba(255,255,255,0.06)', color:'rgba(255,255,255,0.70)', border:'1px solid rgba(255,255,255,0.10)' } as React.CSSProperties,
  btnDanger: { background:'rgba(234,0,58,0.12)', color:'#EA003A', border:'1px solid rgba(234,0,58,0.25)' } as React.CSSProperties,
}

// ── Confirm Modal ───────────────────────────────────────────
// Generic admin-confirmation dialog used before any sensitive action
// (sending guest email, marking a verdict, marking host pay as Paid, etc.)
function ConfirmModal({ title, message, confirmLabel, onConfirm, onCancel }: {
  title: string, message: string, confirmLabel: string, onConfirm: () => void, onCancel: () => void,
}) {
  const [busy, setBusy] = useState(false)

  async function handleConfirm() {
    if (busy) return
    setBusy(true)
    try {
      await onConfirm()
    } finally {
      setBusy(false)
    }
  }

  // Portaled to <body>: this used to render inside DayPanel, which is itself
  // a position:fixed + overflowY:auto scroller. A fixed overlay nested in a
  // scrolling fixed parent can paint in one place and hit-test in another
  // (notably iOS Safari once the panel is scrolled), leaving a dimmed screen
  // whose buttons don't respond — the "froze, status never saved" report.
  return createPortal(
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.60)', zIndex:1000, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px', fontFamily:'Inter, sans-serif' }}>
      <div style={{ ...S.card, width:'100%', maxWidth:'380px', background:'#1A0015', border:'1px solid rgba(234,0,58,0.25)' }}>
        <h3 style={{ fontWeight:600, fontSize:'16px', color:'#fff', margin:'0 0 10px' }}>{title}</h3>
        <p style={{ fontSize:'13px', color:'rgba(255,255,255,0.65)', lineHeight:1.6, margin:'0 0 20px' }}>{message}</p>
        <div style={{ display:'flex', gap:'8px', justifyContent:'flex-end' }}>
          <button onClick={onCancel} disabled={busy} style={{ ...S.btn, ...S.btnGhost, opacity: busy ? 0.5 : 1 }}>Never mind</button>
          <button onClick={handleConfirm} disabled={busy} style={{ ...S.btn, ...S.btnRed, opacity: busy ? 0.7 : 1 }}>{busy ? 'Working…' : confirmLabel}</button>
        </div>
      </div>
    </div>,
    document.body
  )
}

// ── Day Panel ───────────────────────────────────────────────
type PanelTab = 'plan' | 'bookings' | 'money' | 'review'
const PANEL_TABS: [PanelTab, string][] = [['plan', 'Plan'], ['bookings', 'Bookings'], ['money', 'Money'], ['review', 'Review']]
let lastPanelTab: PanelTab = 'plan'
// Set by a link (e.g. from Mission Control): which booking to highlight when the panel opens.
let panelFocus: { booking?: string; tab?: PanelTab } = {}
// The 3 statuses you choose; Cancelled is a separate link, Reviewed comes from the Review tab.
const STATUS_BUTTONS: [string, string][] = [['Pending', 'Pending'], ['Operation Confirmed', 'Confirmed'], ['Completed', 'Completed']]
const statusOn = (cur: string, v: string) => v === 'Pending' ? (cur === 'Pending' || cur === 'Pre-confirmation' || !cur) : v === 'Completed' ? (cur === 'Completed' || cur === 'Reviewed') : cur === v
const statusChip = (cur: string): [string, 'grey' | 'green' | 'red' | 'blue'] =>
  cur === 'Cancelled / Rescheduled' ? ['Cancelled', 'red'] : cur === 'Reviewed' ? ['Completed · ✓ Reviewed', 'green'] : cur === 'Completed' ? ['Completed', 'green'] : cur === 'Operation Confirmed' ? ['Confirmed', 'green'] : ['Pending', 'grey']

// A section that folds down: one tap on the title row opens or closes it.
function Fold({ title, summary, summaryColor, open, onToggle, children }: { title: string; summary?: string; summaryColor?: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div style={{ background:'rgba(255,255,255,0.03)', border:'1px solid rgba(255,255,255,0.08)', borderRadius:'12px', marginBottom:'12px' }}>
      <button type="button" onClick={onToggle} aria-expanded={open}
        style={{ width:'100%', minHeight:'48px', padding:'0 14px', display:'flex', justifyContent:'space-between', alignItems:'center', gap:'10px', background:'transparent', border:0, color:'#fff', cursor:'pointer', fontFamily:'Inter, sans-serif', fontSize:'13px', fontWeight:600, textAlign:'left' }}>
        <span>{title}</span>
        <span style={{ display:'flex', alignItems:'center', gap:'8px', fontSize:'12px', fontWeight:500, color: summaryColor ?? 'rgba(255,255,255,0.6)', whiteSpace:'nowrap' }}>
          {summary}
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" style={{ transform: open ? 'rotate(180deg)' : 'none' }}><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </span>
      </button>
      {open && <div style={{ padding:'0 14px 14px' }}>{children}</div>}
    </div>
  )
}

function DayPanel({ event, onClose, onUpdate }: { event: EventDate, onClose: () => void, onUpdate: () => void }) {
  const [bookings, setBookings] = useState<Booking[]>([])
  const [otaBookings, setOtaBookings] = useState<OTABooking[]>([])
  const [cancelledRows, setCancelledRows] = useState<CancelledRow[]>([])
  const [answers, setAnswers] = useState<Answer[]>([])
  const [focus] = useState(() => { const f = panelFocus; panelFocus = {}; return f })
  const focusId = focus.booking
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [addingOTA, setAddingOTA] = useState(false)
  const [addingExp, setAddingExp] = useState(false)
  // Set when the add form is being reused to edit an existing row.
  const [editingOtaId, setEditingOtaId] = useState<string|null>(null)
  const [editingExpId, setEditingExpId] = useState<string|null>(null)
  // Locks the Save buttons while a save is in flight — a second tap used to
  // insert the same expense / booking twice (the server also dedupes).
  const [savingForm, setSavingForm] = useState<'ota'|'exp'|null>(null)
  const [detailLoadedId, setDetailLoadedId] = useState<string|null>(null)
  const [otaForm, setOtaForm] = useState({ source:'klook', guest_name:'', guest_email:'', quantity:1, total_paid:'' })
  const [expForm, setExpForm] = useState({ category:'van', description:'', amount:'' })
  const [localEvent, setLocalEvent] = useState(event)
  // Host choices: the usual four plus every display name on the Team page, so
  // whatever name a host signs in with can be assigned (and their Host view,
  // report and earnings match the night).
  const [hostNames, setHostNames] = useState<string[]>(HOSTS)
  useEffect(() => {
    fetch('/api/admin/hosts').then((r) => (r.ok ? r.json() : null)).then((j) => {
      const names = (j?.hosts ?? []).map((h: any) => (h.displayName ?? '').trim()).filter(Boolean)
      setHostNames(Array.from(new Set([...HOSTS, ...names])))
    }).catch(() => {})
  }, [])

  // ── Panel layout (Dec 2026): four tabs, fold-down sections ──
  // The tab you were on stays when you open another night.
  const [tab, setTab] = useState<PanelTab>(() => focus.tab ?? lastPanelTab)
  useEffect(() => { lastPanelTab = tab }, [tab])
  const [bookingSource, setBookingSource] = useState<'web'|'ota'>('ota')
  const routeMissing = !event.meet_up_location || !event.whatsapp_group_link || !event.venue_route?.venue1
  const [folds, setFolds] = useState({ route: routeMissing, notes: false, msgs: false, exp: true, hostPay: false })
  useEffect(() => {
    setFolds(f => ({ ...f, route: !event.meet_up_location || !event.whatsapp_group_link || !event.venue_route?.venue1 }))
  }, [event.id])
  const toggleFold = (k: keyof typeof folds) => setFolds(f => ({ ...f, [k]: !f[k] }))
  // The 8 PM checklist, same as the Tonight page.
  const [checklist, setChecklist] = useState<{ key: string; label: string; ok: boolean; detail?: string }[] | null>(null)
  const refreshChecklist = useCallback(() => {
    fetch(`/api/admin/tonight/${event.id}`, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null))
      .then(j => setChecklist(j?.checklist ?? []))
      .catch(() => setChecklist([]))
  }, [event.id])

  // ── Operations layer state ──
  const [confirmModal, setConfirmModal] = useState<{ title:string, message:string, confirmLabel:string, onConfirm:()=>void } | null>(null)
  const [hostFeeInput, setHostFeeInput] = useState<string>('')
  // "Pay host" step: van + drinks paid together with the host fee.
  const [payVan, setPayVan] = useState('')
  const [payDrinks, setPayDrinks] = useState('')
  const [payPersonal, setPayPersonal] = useState(false)
  const [briefCopyState, setBriefCopyState] = useState<'idle'|'copied'>('idle')
  const [preConfirmCopyState, setPreConfirmCopyState] = useState<'idle'|'copied'>('idle')

  useEffect(() => {
    setHostFeeInput(event.host_fee_final != null ? String(event.host_fee_final) : '')
  }, [event.id, event.host_fee_final])

  const [opsDraft, setOpsDraft] = useState({
    meet_up_location: event.meet_up_location || '',
    whatsapp_group_link: event.whatsapp_group_link || '',
    van_or_taxi_contact: event.van_or_taxi_contact || '',
    special_notes: event.special_notes || '',
    venue1: event.venue_route?.venue1 || '',
    venue2: event.venue_route?.venue2 || '',
    venue3: event.venue_route?.venue3 || '',
    venue4: event.venue_route?.venue4 || '',
    backup: event.venue_route?.backup || '',
    route_notes: event.venue_route?.notes || '',
  })
  useEffect(() => {
    setOpsDraft({
      meet_up_location: event.meet_up_location || '',
      whatsapp_group_link: event.whatsapp_group_link || '',
      van_or_taxi_contact: event.van_or_taxi_contact || '',
      special_notes: event.special_notes || '',
      venue1: event.venue_route?.venue1 || '',
      venue2: event.venue_route?.venue2 || '',
      venue3: event.venue_route?.venue3 || '',
      venue4: event.venue_route?.venue4 || '',
      backup: event.venue_route?.backup || '',
      route_notes: event.venue_route?.notes || '',
    })
  }, [event.id])

  useEffect(() => {
    setLocalEvent(event)
    loadDetail()
  }, [event.id])

  async function loadDetail() {
    const params = new URLSearchParams({ eventDate: event.event_date, nightSlug: event.night_slug })
    const res = await fetch(`/api/admin/dashboard/day-detail?${params}`)
    const data = await res.json().catch(() => ({} as any))
    setBookings(data.bookings || [])
    setOtaBookings(data.otaBookings || [])
    setCancelledRows(data.cancelled || [])
    setAnswers(data.answers || [])
    setExpenses(data.expenses || [])
    setDetailLoadedId(event.id)
  }

  async function toggleOpen() {
    await fetch(`/api/admin/dashboard/events/${localEvent.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isOpen: !localEvent.is_open }),
    })
    setLocalEvent(e => ({ ...e, is_open: !e.is_open }))
    onUpdate()
  }

  async function updateHost(host: string) {
    await fetch(`/api/admin/dashboard/events/${localEvent.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hostAssigned: host }),
    })
    setLocalEvent(e => ({ ...e, host_assigned: host }))
    onUpdate()
  }

  async function addOTA() {
    if (savingForm) return
    setSavingForm('ota')
    try { await saveOTAForm() } finally { setSavingForm(null) }
  }

  async function saveOTAForm() {
    const fields = {
      source: otaForm.source,
      guestName: otaForm.guest_name,
      guestEmail: otaForm.guest_email,
      quantity: otaForm.quantity,
      totalPaid: parseInt(otaForm.total_paid) || 0,
    }
    const res = await fetch('/api/admin/dashboard/ota-bookings', {
      method: editingOtaId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editingOtaId
        ? { id: editingOtaId, ...fields }
        : { eventDate: event.event_date, nightSlug: event.night_slug, ...fields }),
    }).catch(() => null)
    if (!res || !res.ok) {
      const body = res ? await res.json().catch(() => ({} as any)) : {}
      alert(`Couldn't save this booking: ${body.error || 'network error, please try again'}`)
      return
    }
    closeOtaForm()
    loadDetail()
    onUpdate()
  }

  function startEditOTA(o: OTABooking) {
    setEditingOtaId(o.id)
    setOtaForm({ source:o.source, guest_name:o.guest_name||'', guest_email:o.guest_email||'', quantity:o.quantity||1, total_paid:String(o.total_paid||0) })
    setAddingOTA(true)
  }

  function closeOtaForm() {
    setAddingOTA(false)
    setEditingOtaId(null)
    setOtaForm({ source:'klook', guest_name:'', guest_email:'', quantity:1, total_paid:'' })
  }

  function deleteOTABooking(o: OTABooking) {
    setConfirmModal({
      title: 'Remove this OTA booking?',
      message: `Remove ${o.guest_name || 'this guest'} (${o.source}, ${o.quantity} ticket${o.quantity===1?'':'s'})? This cannot be undone.`,
      confirmLabel: 'Remove',
      onConfirm: async () => {
        try {
          const res = await fetch('/api/delete-ota-booking', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: o.id }),
          })
          if (!res.ok) {
            const body = await res.json().catch(() => ({} as any))
            alert(`Couldn't remove this booking: ${body.error || res.statusText}`)
            return
          }
          await loadDetail()
          onUpdate()
        } catch (err: any) {
          alert(`Couldn't remove this booking: ${err?.message || 'network error, please try again'}`)
        } finally {
          setConfirmModal(null)
        }
      },
    })
  }

  async function addExpense() {
    if (savingForm) return
    setSavingForm('exp')
    try { await saveExpenseForm() } finally { setSavingForm(null) }
  }

  async function saveExpenseForm() {
    const fields = {
      category: expForm.category,
      description: expForm.description,
      amount: parseInt(expForm.amount) || 0,
    }
    const res = await fetch('/api/admin/dashboard/expenses', {
      method: editingExpId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editingExpId
        ? { id: editingExpId, ...fields }
        : { eventDate: event.event_date, nightSlug: event.night_slug, ...fields }),
    }).catch(() => null)
    if (!res || !res.ok) {
      const body = res ? await res.json().catch(() => ({} as any)) : {}
      alert(`Couldn't save this expense: ${body.error || 'network error, please try again'}`)
      return
    }
    closeExpForm()
    loadDetail()
  }

  function startEditExpense(e: Expense) {
    setEditingExpId(e.id)
    setExpForm({ category:e.category, description:e.description||'', amount:String(e.amount||0) })
    setAddingExp(true)
  }

  function closeExpForm() {
    setAddingExp(false)
    setEditingExpId(null)
    setExpForm({ category:'van', description:'', amount:'' })
  }

  function deleteExpense(e: Expense) {
    setConfirmModal({
      title: 'Delete this expense?',
      message: `Delete ${e.category.replace('_',' ')} ฿${(e.amount||0).toLocaleString()}${e.description ? ` (${e.description})` : ''}? This cannot be undone.`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          const res = await fetch('/api/admin/dashboard/expenses', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: e.id }),
          })
          if (!res.ok) {
            const body = await res.json().catch(() => ({} as any))
            alert(`Couldn't delete this expense: ${body.error || res.statusText}`)
            return
          }
          if (editingExpId === e.id) closeExpForm()
          await loadDetail()
        } catch (err: any) {
          alert(`Couldn't delete this expense: ${err?.message || 'network error, please try again'}`)
        } finally {
          setConfirmModal(null)
        }
      },
    })
  }

  // ── Operations layer handlers ──
  // Security migration (Phase 2A): previously wrote directly to event_dates
  // via the anon-key client (same permissive public UPDATE policy toggleOpen/
  // updateHost used above); now routed through the same requireAdmin()-gated
  // PATCH endpoint they use, via an explicit field-name allowlist server-side.
  //
  // Regression fix (verdict/modal freeze): this previously fired the PATCH
  // and applied the local optimistic update unconditionally, never checking
  // whether the request actually succeeded — matching the OLD anon-key
  // client's behavior, but not the res.ok-checked pattern this same file
  // already uses for deleteOTABooking/updateAttendance. A confirm-modal
  // caller (updateVerdict, markHostPaid) also never awaited this, so the
  // modal closed before the save even reached the server, leaving no visual
  // feedback while a request was still in flight. Now returns whether the
  // save succeeded, and both confirm-modal callers await it.
  async function saveOpsField(patch: Partial<EventDate>): Promise<boolean> {
    const body: Record<string, any> = {}
    if ('operation_verdict' in patch) body.operationVerdict = patch.operation_verdict
    if ('meet_up_location' in patch) body.meetUpLocation = patch.meet_up_location
    if ('whatsapp_group_link' in patch) body.whatsappGroupLink = patch.whatsapp_group_link
    if ('venue_route' in patch) body.venueRoute = patch.venue_route
    if ('van_or_taxi_contact' in patch) body.vanOrTaxiContact = patch.van_or_taxi_contact
    if ('special_notes' in patch) body.specialNotes = patch.special_notes
    if ('host_fee_final' in patch) body.hostFeeFinal = patch.host_fee_final
    if ('host_payment_status' in patch) body.hostPaymentStatus = patch.host_payment_status
    // Hard timeout so a stalled request can never leave the confirm modal
    // stuck on "Working…" with no way out.
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    try {
      const res = await fetch(`/api/admin/dashboard/events/${localEvent.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      })
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({} as any))
        alert(`Couldn't save: ${errBody.error || res.statusText}`)
        return false
      }
    } catch (err: any) {
      alert(err?.name === 'AbortError'
        ? "Couldn't save: the request timed out. Please try again."
        : `Couldn't save: ${err?.message || 'network error, please try again'}`)
      return false
    } finally {
      clearTimeout(timer)
    }
    setLocalEvent(e => ({ ...e, ...patch }))
    onUpdate()
    return true
  }

  function updateVerdict(verdict: string) {
    if (VERDICT_REQUIRING_CONFIRM.includes(verdict)) {
      setConfirmModal({
        title: verdict === 'Operation Confirmed' ? 'Confirm operation?' : 'Cancel / reschedule this date?',
        message: verdict === 'Operation Confirmed'
          ? `Mark ${localEvent.night_name} on ${event.event_date} as Operation Confirmed? This unlocks the "Send Confirmed Meetup" email.`
          : `Mark ${localEvent.night_name} on ${event.event_date} as Cancelled / Rescheduled? This does not automatically refund or notify guests — use the Bookings tab for that.`,
        confirmLabel: 'Confirm',
        onConfirm: async () => { await saveOpsField({ operation_verdict: verdict }); setConfirmModal(null) },
      })
    } else {
      saveOpsField({ operation_verdict: verdict })
    }
  }

  function updateVenueRoute(patch: Partial<VenueRoute>) {
    const next = { ...(localEvent.venue_route || {}), ...patch }
    saveOpsField({ venue_route: next })
  }

  async function updateAttendance(table: 'bookings'|'ota_bookings', id: string, status: string) {
    const doUpdate = async () => {
      try {
        const res = await fetch('/api/update-attendance', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ table, id, status }),
        })
        if (!res.ok) {
          const body = await res.json().catch(() => ({} as any))
          alert(`Couldn't update attendance: ${body.error || res.statusText}`)
          return
        }
        await loadDetail()
      } catch (err: any) {
        alert(`Couldn't update attendance: ${err?.message || 'network error, please try again'}`)
      } finally {
        setConfirmModal(null)
      }
    }
    if (status === 'no_show') {
      setConfirmModal({
        title: 'Mark as no-show?',
        message: 'This affects the suggested host fee calculation (based on checked-in guest count).',
        confirmLabel: 'Mark no-show',
        onConfirm: doUpdate,
      })
    } else {
      doUpdate()
    }
  }

  function saveHostFee() {
    const val = parseInt(hostFeeInput)
    saveOpsField({ host_fee_final: isNaN(val) ? null : val, host_payment_status: localEvent.host_payment_status === 'Not calculated' ? 'Calculated' : localEvent.host_payment_status })
  }

  function useSuggestedFee(suggested: number) {
    setHostFeeInput(String(suggested))
    saveOpsField({ host_fee_final: suggested, host_payment_status: localEvent.host_payment_status === 'Not calculated' ? 'Calculated' : localEvent.host_payment_status })
  }

  // Uses the fee currently in the input (falling back to the suggested fee)
  // and saves it together with 'Paid' in one request. Previously the popup
  // read the last *saved* host_fee_final, which went stale once attendance
  // changed the suggested fee (e.g. ฿1,500 saved earlier, ฿2,400 after 8
  // check-ins) — so the popup showed, and the record kept, the old amount.
  function markHostPaid(suggested: number) {
    const typed = parseInt(hostFeeInput)
    // Ticking "paid on personal card" means Guide hosted: no host fee unless one is typed.
    const fee = isNaN(typed) ? (payPersonal ? 0 : suggested) : typed
    const mismatch = fee !== suggested
      ? ` Note: the suggested fee for ${checkedInGuests} checked-in guest${checkedInGuests!==1?'s':''} is ฿${suggested.toLocaleString()}.`
      : ''
    const van = Math.max(0, parseInt(payVan) || 0)
    const drinks = Math.max(0, parseInt(payDrinks) || 0)
    const logged = (cat: string) => expenses.filter(e => e.category === cat).reduce((s, e) => s + e.amount, 0)
    const already = [['van', van, logged('van')], ['drinks', drinks, logged('drinks')]]
      .filter(([, add, has]) => (add as number) > 0 && (has as number) > 0)
      .map(([cat, add, has]) => `${cat} ฿${(has as number).toLocaleString()} is already logged — this adds ฿${(add as number).toLocaleString()} more`)
    const paidOn = new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric' })
    const parts = [`host fee ฿${fee.toLocaleString()}`, van ? `van / taxi ฿${van.toLocaleString()}` : '', drinks ? `drinks ฿${drinks.toLocaleString()}` : ''].filter(Boolean)
    const total = fee + van + drinks
    setConfirmModal({
      title: 'Pay host?',
      message: `Save ${parts.join(' + ')} = ฿${total.toLocaleString()} on this night, and mark ${localEvent.host_assigned || 'the assigned host'} as Paid (${paidOn}).`
        + (payPersonal ? ' Van / drinks noted as paid on personal K-Bank card.' : '')
        + (already.length ? ` Note: ${already.join('; ')}.` : '')
        + mismatch,
      confirmLabel: `Pay ฿${total.toLocaleString()}`,
      onConfirm: async () => {
        const ok = await saveOpsField({ host_fee_final: fee, host_payment_status: 'Paid' })
        if (ok) {
          setHostFeeInput(String(fee))
          const desc = `Pay host step, paid ${paidOn}` + (payPersonal ? ' — paid on personal K-Bank card' : '')
          for (const [category, amount] of [['van', van], ['drinks', drinks]] as const) {
            if (!amount) continue
            const res = await fetch('/api/admin/dashboard/expenses', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ eventDate: event.event_date, nightSlug: event.night_slug, category, description: desc, amount }),
            }).catch(() => null)
            if (!res || !res.ok) alert(`Host fee saved, but the ${category} cost (฿${amount.toLocaleString()}) didn't save — add it under Expenses.`)
          }
          setPayVan(''); setPayDrinks(''); setPayPersonal(false)
          await loadDetail()
        }
        setConfirmModal(null)
      },
    })
  }

  function copyPreConfirmMessage() {
    navigator.clipboard.writeText(PRE_CONFIRMATION_MESSAGE)
    setPreConfirmCopyState('copied')
    setTimeout(() => setPreConfirmCopyState('idle'), 2500)
  }

  function buildHostBriefText(): string {
    const route = localEvent.venue_route || {}
    const dateObj2 = new Date(event.event_date + 'T00:00:00')
    const fmtDate = dateObj2.toLocaleDateString('en', { weekday:'long', day:'numeric', month:'long', year:'numeric' })
    const guestLines = [
      ...bookings.map(b => `  - ${b.guest_name||b.guest_email} (${b.quantity} ticket${b.quantity>1?'s':''}) — website — ${b.attendance_status}`),
      ...otaBookings.map(o => `  - ${o.guest_name||'Guest'} (${o.quantity} ticket${o.quantity>1?'s':''}) — ${o.source} — ${o.attendance_status}`),
    ]
    return [
      `HOST BRIEF — ${localEvent.night_name}`,
      `Date: ${fmtDate}`,
      `Meet-up time: 9:30 PM`,
      `Meet-up location: ${localEvent.meet_up_location || '(not set)'}`,
      `Assigned host: ${localEvent.host_assigned || '(unassigned)'}`,
      `Total guests: ${totalGuests}`,
      ``,
      `GUEST LIST (${totalGuests}):`,
      ...(guestLines.length ? guestLines : ['  (no guests yet)']),
      ``,
      `WhatsApp group: ${localEvent.whatsapp_group_link || '(not set)'}`,
      ``,
      `VENUE ROUTE:`,
      `  Venue 1 (meet-up): ${route.venue1 || '(not set)'}`,
      `  Venue 2: ${route.venue2 || '-'}`,
      `  Venue 3: ${route.venue3 || '-'}`,
      `  Venue 4: ${route.venue4 || '-'}`,
      `  Backup venue: ${route.backup || '-'}`,
      `  Route notes: ${route.notes || '-'}`,
      ``,
      `Van/taxi contact: ${localEvent.van_or_taxi_contact || '(not set)'}`,
      ``,
      `SPECIAL NOTES: ${localEvent.special_notes || '(none)'}`,
      ``,
      `Emergency / Guide contact: WhatsApp https://wa.me/66660399569 · bangkokclubcrawl@gmail.com`,
    ].join('\n')
  }

  function copyHostBrief() {
    navigator.clipboard.writeText(buildHostBriefText())
    setBriefCopyState('copied')
    setTimeout(() => setBriefCopyState('idle'), 2500)
  }

  function downloadHostBrief() {
    const blob = new Blob([buildHostBriefText()], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `host-brief-${event.event_date}-${event.night_slug}.txt`
    a.click()
    URL.revokeObjectURL(url)
  }

  function sendMeetupIssuesFor(): string[] {
    const issues: string[] = []
    if (localEvent.operation_verdict !== 'Operation Confirmed') issues.push('Operation verdict must be "Operation Confirmed"')
    if (!localEvent.meet_up_location) issues.push('Meet-up location is not set')
    if (!localEvent.whatsapp_group_link) issues.push('WhatsApp group link is not set')
    const confirmedGuestCount = bookings.filter(b=>b.attendance_status!=='no_show').length + otaBookings.filter(o=>o.attendance_status!=='no_show').length
    if (confirmedGuestCount === 0) issues.push('There are no confirmed guests for this date')
    return issues
  }

  const webGuests = bookings.reduce((s,b) => s+b.quantity, 0)
  const otaGuests = otaBookings.reduce((s,b) => s+b.quantity, 0)
  const totalGuests = webGuests + otaGuests
  const webRev = bookings.reduce((s,b) => s+b.total_paid, 0)
  const otaRev = otaBookings.reduce((s,b) => s+(b.total_paid||0), 0)
  const totalRev = webRev + otaRev
  // Host cost = the final host fee (same rule as the Operations sheet); a
  // 'host_pay' expense only counts when no final fee is set.
  const hostFeeSet = localEvent.host_fee_final != null
  const totalExp = expenses.reduce((s,e) => s+e.amount, 0)
  const hostPayExp = expenses.filter(e => e.category === 'host_pay').reduce((s,e) => s+e.amount, 0)
  const profit = totalRev - totalExp + (hostFeeSet ? hostPayExp - localEvent.host_fee_final! : 0)
  const minMet = totalGuests >= 5
  const checkedInGuests = bookings.reduce((s,b)=>s+peopleHere(b as any),0)
    + otaBookings.reduce((s,o)=>s+peopleHere(o as any),0)
  const suggestedFee = suggestedHostFee(checkedInGuests)

  // Review tab: opens after the night, once every host's report is in.
  const nightPast = event.event_date <= bangkokNow().date
  const verdict = localEvent.operation_verdict || 'Pending'
  const cancelledNight = verdict === 'Cancelled / Rescheduled'
  const review = useReview(localEvent.id, nightPast && !cancelledNight)
  const reviewReady = nightPast && !cancelledNight && reportsIn(review.data)
  const reviewed = verdict === 'Reviewed'
  const vanCost = expenses.filter(e => e.category === 'van').reduce((s, e) => s + e.amount, 0)
  const noShowNames = [...bookings, ...otaBookings].filter((b: any) => b.attendance_status === 'no_show').map((b: any) => `${b.guest_name || 'Guest'} (${b.quantity})`)
  useEffect(() => { if (tab === 'review' && !reviewReady && (review.data || !nightPast || cancelledNight)) setTab('plan') }, [tab, reviewReady, review.data, nightPast, cancelledNight])

  // Guest answers and "moved in" flags per booking, for the Bookings rows.
  const answerByBooking = new Map<string, Answer>()
  for (const a of answers) if (!answerByBooking.has(a.bookingId)) answerByBooking.set(a.bookingId, a)
  const movedFrom = (b: any) => b.booked_for_date && b.booked_for_date !== event.event_date ? `↪ Moved from ${shortDate(b.booked_for_date)}` : ''
  const noShowCount = [...bookings, ...otaBookings].filter((b: any) => b.attendance_status === 'no_show').reduce((n, b: any) => n + b.quantity, 0)

  // A link that names a booking opens it on the Bookings tab, highlighted.
  useEffect(() => {
    if (!focusId || detailLoadedId !== event.id) return
    if (otaBookings.some(o => o.id === focusId)) setBookingSource('ota')
    else if (bookings.some(b => b.id === focusId)) setBookingSource('web')
    setTab('bookings')
    setTimeout(() => document.getElementById(`bk-${focusId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 150)
  }, [focusId, detailLoadedId])
  // Keep the final-fee input in step with the suggested fee as check-ins
  // change, as long as it hasn't been paid and nobody typed a custom amount
  // (i.e. the input still equals the previous suggestion, or is empty).
  // Only reacts to attendance edits, not to the panel's own initial load or
  // switching to another date.
  const prevSuggestedRef = useRef<number|null>(null)
  useEffect(() => {
    if (detailLoadedId !== event.id) { prevSuggestedRef.current = null; return }
    const prev = prevSuggestedRef.current
    prevSuggestedRef.current = suggestedFee
    if (prev === null || prev === suggestedFee) return
    if (localEvent.host_payment_status === 'Paid') return
    if (hostFeeInput === '' || parseInt(hostFeeInput) === prev) setHostFeeInput(String(suggestedFee))
  }, [suggestedFee, detailLoadedId, event.id])
  const meetupIssues = sendMeetupIssuesFor()
  const checklistLeft = (checklist ?? []).filter(c => !c.ok).length
  useEffect(() => { setChecklist(null) }, [event.id])
  useEffect(() => {
    const t = setTimeout(refreshChecklist, 300)
    return () => clearTimeout(t)
  }, [refreshChecklist, localEvent.host_assigned, localEvent.meet_up_location, localEvent.whatsapp_group_link, JSON.stringify(localEvent.venue_route)])
  const routeSet = [localEvent.meet_up_location, localEvent.whatsapp_group_link, localEvent.venue_route?.venue1, localEvent.van_or_taxi_contact].filter(Boolean).length
  const routeSummary = routeSet === 4 ? 'All set' : `${routeSet} of 4 set`
  const meetupSent = [...bookings, ...otaBookings].filter((b: any) => b.meetup_sent_at).length
  const meetupSummary = `Meet-up email: ${meetupSent} of ${bookings.length + otaBookings.length} sent`

  const dateObj = new Date(event.event_date + 'T00:00:00')
  const formattedDate = dateObj.toLocaleDateString('en', { weekday:'long', day:'numeric', month:'long' })

  return (
    // Full-width on a narrow phone (this fixed panel previously hardcoded
    // width:420px, which on any viewport under 420px pushed its own left
    // edge off-screen — since `right:0` anchors the panel to the viewport's
    // right edge, a wider-than-viewport fixed element extends past the left
    // edge rather than being clipped, forcing page-level horizontal scroll.
    // That was the actual mechanism behind the reported overflow/clipping,
    // not the content inside the panel. `maxWidth` still caps it at 420px
    // from the sm breakpoint up, so desktop is pixel-identical to before.
    <div className="w-full sm:max-w-[420px]" style={{ position:'fixed', top:0, right:0, bottom:0, background:'#1A0015', borderLeft:'1px solid rgba(255,255,255,0.08)', zIndex:200, overflowY:'auto', fontFamily:'Inter, sans-serif' }}>
      {/* Header: night, at-a-glance numbers and the four tabs stay put */}
      <div style={{ padding:'16px 20px 12px', borderBottom:'1px solid rgba(255,255,255,0.08)', position:'sticky', top:0, background:'#1A0015', zIndex:10, display:'grid', gap:'12px' }}>
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', gap:'12px' }}>
          <div>
            <p style={{ ...S.eyebrow, marginBottom:'4px' }}>{formattedDate}</p>
            <h2 style={{ fontWeight:600, fontSize:'18px', color:'#fff', margin:0 }}>{localEvent.night_name}</h2>
            <div style={{ marginTop:'6px' }}><Chip text={statusChip(verdict)[0]} tone={statusChip(verdict)[1]} /></div>
          </div>
          <div style={{ display:'flex', gap:'8px', alignItems:'center' }}>
            <OnSaleToggle on={localEvent.is_open} onChange={() => toggleOpen()} />
            <button onClick={onClose} aria-label="Close panel" style={{ ...S.btn, ...S.btnGhost, padding:'0 12px' }}>✕</button>
          </div>
        </div>
        <div style={{ display:'grid', gridTemplateColumns:'repeat(4, minmax(0, 1fr))', gap:'6px' }}>
          {[
            { label:'GUESTS', val:String(totalGuests), sub: localEvent.capacity != null ? `/${localEvent.capacity}` : '', color: minMet ? '#fff' : '#FCD34D' },
            { label:'VANS', val:String(localEvent.van_count ?? 1), sub: (localEvent.van_count ?? 1) === 1 ? ' van' : ' vans' },
            { label:'IN', val:String(checkedInGuests), sub:`/${totalGuests}` },
            { label:'PROFIT', val:`฿${profit.toLocaleString()}`, sub:'', color: profit >= 0 ? '#fff' : '#FCA5A5' },
          ].map(t => (
            <div key={t.label} style={{ background:'rgba(255,255,255,0.05)', borderRadius:'10px', padding:'7px 9px', minWidth:0 }}>
              <p style={{ fontSize:'10px', letterSpacing:'0.08em', color:'rgba(255,255,255,0.6)', margin:0 }}>{t.label}</p>
              <p style={{ fontSize:'15px', fontWeight:700, color: t.color ?? '#fff', margin:'2px 0 0', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{t.val}<span style={{ fontSize:'11px', fontWeight:500, color:'rgba(255,255,255,0.6)' }}>{t.sub}</span></p>
            </div>
          ))}
        </div>
        <div role="tablist" aria-label="Night panel sections" style={{ display:'grid', gridTemplateColumns:'repeat(4, minmax(0, 1fr))', gap:'4px', background:'rgba(255,255,255,0.05)', padding:'4px', borderRadius:'10px' }}>
          {PANEL_TABS.map(([k, label]) => {
            const on = tab === k
            const toApprove = answers.filter(a => a.state === 'chosen').length
            const badge = k === 'plan' && (checklistLeft || toApprove) ? String((checklistLeft || 0) + toApprove) : k === 'review' && reviewReady && !reviewed ? '●' : ''
            const locked = k === 'review' && !reviewReady
            return (
              <button key={k} type="button" role="tab" aria-selected={on} aria-disabled={locked}
                title={locked ? (cancelledNight ? 'Cancelled night: nothing to review' : 'Opens after the night is completed and every host report is in') : undefined}
                onClick={() => { if (locked) return; setTab(k); if (k === 'bookings' && tab !== 'bookings') loadDetail(); if (k === 'review') { review.reload(); loadDetail() } }}
                style={{ height:'36px', border:0, borderRadius:'8px', fontSize:'13px', fontWeight:600, cursor: locked ? 'not-allowed' : 'pointer', fontFamily:'Inter, sans-serif', background: on ? '#EA003A' : 'transparent', color: locked ? 'rgba(255,255,255,0.5)' : on ? '#fff' : 'rgba(255,255,255,0.75)' }}>
                {label}{badge && <span style={{ marginLeft:'4px', fontSize:'11px', color: on ? '#fff' : '#FCD34D' }}>{badge}</span>}
              </button>
            )
          })}
        </div>
        {!reviewReady && !cancelledNight && <p style={{ margin:0, fontSize:'11px', color:'rgba(255,255,255,0.5)' }}>🔒 Review opens after the night is completed and every host report is in.</p>}
      </div>

      <div style={{ padding:'16px 20px 40px' }}>

        {/* ── PLAN: decide first, then the 8 PM list, vans, meet-up ── */}
        {tab === 'plan' && (<>
          <AnswersCard eventId={localEvent.id} answers={answers} onChanged={() => { loadDetail(); onUpdate() }} />
          <VanPanel compact eventId={localEvent.id} mainHost={localEvent.host_assigned || null} onMainHost={updateHost} onChanged={() => { onUpdate(); refreshChecklist() }}
            decision={<>
              {cancelledNight ? (
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:'8px', padding:'10px 12px', borderRadius:'8px', background:'rgba(234,0,58,0.14)', border:'1px solid rgba(234,0,58,0.4)' }}>
                  <span style={{ fontSize:'13px', fontWeight:600, color:'#FDA4AF' }}>This night is cancelled</span>
                  <button type="button" onClick={() => saveOpsField({ operation_verdict: 'Pending' })} style={{ ...S.btn, ...S.btnGhost, height:'32px', padding:'0 12px', fontSize:'12px' }}>Reopen</button>
                </div>
              ) : (<>
                <div style={{ display:'grid', gridTemplateColumns:'repeat(3, minmax(0, 1fr))', gap:'6px' }}>
                  {STATUS_BUTTONS.map(([v, text]) => {
                    const on = statusOn(verdict, v)
                    return <button key={v} type="button" onClick={() => { if (!on) updateVerdict(v) }} aria-pressed={on}
                      style={{ height:'38px', borderRadius:'8px', fontSize:'13px', fontWeight:600, cursor:'pointer', fontFamily:'Inter, sans-serif', color:'#fff', border:`1px solid ${on ? (v === 'Pending' ? 'rgba(255,255,255,0.55)' : '#22c55e') : 'rgba(255,255,255,0.15)'}`, background: on ? (v === 'Pending' ? 'rgba(255,255,255,0.10)' : 'rgba(34,197,94,0.18)') : 'transparent' }}>{text}</button>
                  })}
                </div>
                <p style={{ fontSize:'12px', color:'rgba(255,255,255,0.55)', margin:0 }}>Completed sets itself when every host report is in.</p>
              </>)}
              <p style={{ fontSize:'12px', color: minMet ? '#6EE7B7' : '#FCD34D', margin:0 }}>{totalGuests} guest{totalGuests===1?'':'s'} · {minMet ? 'minimum of 5 met' : `need ${5-totalGuests} more for the minimum of 5`}</p>
              {!cancelledNight && <button type="button" onClick={() => updateVerdict('Cancelled / Rescheduled')} style={{ alignSelf:'flex-start', padding:0, border:0, background:'transparent', color:'#FB7185', fontSize:'12px', textDecoration:'underline', cursor:'pointer', fontFamily:'Inter, sans-serif' }}>Cancel this night…</button>}
            </>}
          />

          <div style={{ ...S.card, marginBottom:'12px' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'8px' }}>
              <p style={{ ...S.label, margin:0 }}>BEFORE 8 PM{checklist ? ` · ${checklistLeft ? `${checklistLeft} LEFT` : 'ALL DONE'}` : ''}</p>
              <a href={`/dashboard/tonight/${localEvent.id}`} style={{ fontSize:'12px', color:'rgba(255,255,255,0.7)' }}>Tonight page →</a>
            </div>
            {!checklist && <p style={{ fontSize:'13px', color:'rgba(255,255,255,0.4)', margin:0 }}>Loading…</p>}
            {checklist?.map(c => (
              <div key={c.key} style={{ display:'flex', gap:'8px', fontSize:'13px', padding:'2px 0' }}>
                <span style={{ color: c.ok ? '#6EE7B7' : '#FCD34D', width:'14px' }}>{c.ok ? '✓' : '○'}</span>
                <span style={{ color: c.ok ? 'rgba(255,255,255,0.7)' : '#fff' }}>{c.label}{c.detail && (c.key === 'venues' || c.ok) ? <span style={{ color:'rgba(255,255,255,0.5)' }}> · {c.detail}</span> : null}</span>
              </div>
            ))}
          </div>

          <Fold title="Meet-up, WhatsApp & route" summary={routeSummary} open={folds.route} onToggle={() => toggleFold('route')}>
            <div style={{ marginBottom:'14px' }}>
              <label style={S.label}>MEET-UP LOCATION</label>
              <input
                value={opsDraft.meet_up_location}
                onChange={e => setOpsDraft(d => ({ ...d, meet_up_location: e.target.value }))}
                onBlur={() => saveOpsField({ meet_up_location: opsDraft.meet_up_location })}
                style={S.input}
                placeholder="e.g. Havana Social, Sukhumvit Soi 11"
              />
            </div>

            <div style={{ marginBottom:'14px' }}>
              <label style={S.label}>WHATSAPP GROUP LINK</label>
              <input
                value={opsDraft.whatsapp_group_link}
                onChange={e => setOpsDraft(d => ({ ...d, whatsapp_group_link: e.target.value }))}
                onBlur={() => saveOpsField({ whatsapp_group_link: opsDraft.whatsapp_group_link })}
                style={S.input}
                placeholder="https://chat.whatsapp.com/..."
              />
            </div>

            <div style={{ marginBottom:'14px' }}>
              <label style={S.label}>VENUE ROUTE</label>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'8px' }}>
                <input value={opsDraft.venue1} onChange={e=>setOpsDraft(d=>({...d,venue1:e.target.value}))} onBlur={()=>updateVenueRoute({venue1:opsDraft.venue1})} style={S.input} placeholder="Venue 1 (meet-up)"/>
                <input value={opsDraft.venue2} onChange={e=>setOpsDraft(d=>({...d,venue2:e.target.value}))} onBlur={()=>updateVenueRoute({venue2:opsDraft.venue2})} style={S.input} placeholder="Venue 2"/>
                <input value={opsDraft.venue3} onChange={e=>setOpsDraft(d=>({...d,venue3:e.target.value}))} onBlur={()=>updateVenueRoute({venue3:opsDraft.venue3})} style={S.input} placeholder="Venue 3"/>
                <input value={opsDraft.venue4} onChange={e=>setOpsDraft(d=>({...d,venue4:e.target.value}))} onBlur={()=>updateVenueRoute({venue4:opsDraft.venue4})} style={S.input} placeholder="Venue 4 (optional)"/>
                <input value={opsDraft.backup} onChange={e=>setOpsDraft(d=>({...d,backup:e.target.value}))} onBlur={()=>updateVenueRoute({backup:opsDraft.backup})} style={S.input} placeholder="Backup venue (optional)"/>
                <input value={opsDraft.route_notes} onChange={e=>setOpsDraft(d=>({...d,route_notes:e.target.value}))} onBlur={()=>updateVenueRoute({notes:opsDraft.route_notes})} style={S.input} placeholder="Route notes (optional)"/>
              </div>
            </div>

            <div style={{ marginBottom:'14px' }}>
              <label style={S.label}>VAN / TAXI CONTACT</label>
              <input
                value={opsDraft.van_or_taxi_contact}
                onChange={e => setOpsDraft(d => ({ ...d, van_or_taxi_contact: e.target.value }))}
                onBlur={() => saveOpsField({ van_or_taxi_contact: opsDraft.van_or_taxi_contact })}
                style={S.input}
                placeholder="Name / phone"
              />
            </div>
          </Fold>

          <Fold title="Special notes for the host" summary={localEvent.special_notes ? 'Has notes' : 'Empty'} open={folds.notes} onToggle={() => toggleFold('notes')}>
            <div style={{ marginBottom:0 }}>
              <label style={S.label}>SPECIAL NOTES</label>
              <textarea
                value={opsDraft.special_notes}
                onChange={e => setOpsDraft(d => ({ ...d, special_notes: e.target.value }))}
                onBlur={() => saveOpsField({ special_notes: opsDraft.special_notes })}
                style={{ ...S.input, height:'70px', padding:'10px 12px', resize:'vertical' as const }}
                placeholder="Guest issues, dress code warnings, route changes, anything the host should know"
              />
            </div>
          </Fold>
          <Fold title="Messages to guests & host" summary={meetupSummary} open={folds.msgs} onToggle={() => toggleFold('msgs')}>
            {/* Actions */}
            <div style={{ display:'flex', flexDirection:'column', gap:'8px' }}>
              <div style={{ display:'flex', gap:'8px' }}>
                <button onClick={copyHostBrief} style={{ ...S.btn, ...S.btnGhost, flex:1 }}>
                  {briefCopyState==='copied' ? '✓ Copied' : 'Copy Host Brief'}
                </button>
                <button onClick={downloadHostBrief} style={{ ...S.btn, ...S.btnGhost, flex:1 }}>Download .txt</button>
              </div>

              <button onClick={copyPreConfirmMessage} style={{ ...S.btn, ...S.btnGhost }}>
                {preConfirmCopyState==='copied' ? '✓ Copied' : 'Copy Pre-confirmation Message'}
              </button>

              <div style={{ marginTop:'6px' }}>
                <p style={{ ...S.label, marginBottom:'8px' }}>CONFIRMED MEETUP EMAIL</p>
                <MeetupSender
                  eventId={localEvent.id}
                  nightName={localEvent.night_name}
                  eventDate={event.event_date}
                  guests={[
                    ...bookings.map((b: Booking): MeetupGuest => ({ table:'bookings', id:b.id, name:b.guest_name||b.guest_email||'Guest', quantity:b.quantity, email:b.guest_email||null, sentAt:b.meetup_sent_at??null, attendance:b.attendance_status })),
                    ...otaBookings.map((o): MeetupGuest => ({ table:'ota_bookings', id:o.id, name:o.guest_name||'Guest', quantity:o.quantity, email:o.guest_email||null, sentAt:o.meetup_sent_at??null, attendance:o.attendance_status })),
                  ]}
                  blockers={meetupIssues.filter(i => !i.startsWith('There are no confirmed guests'))}
                  palette={MEETUP_PALETTE}
                  onSent={() => { loadDetail(); onUpdate() }}
                />
              </div>
            </div>
          </Fold>
        </>)}

        {/* ── BOOKINGS: website or OTA, one list at a time ── */}
        {tab === 'bookings' && (<>
          <div style={{ marginBottom:'10px' }}>
            <p style={{ margin:0, fontSize:'13px', fontWeight:600, color:'#fff' }}>{nightPast || checkedInGuests ? `${checkedInGuests} of ${totalGuests} checked in${noShowCount ? ` · ${noShowCount} no-show${noShowCount === 1 ? '' : 's'}` : ''}` : `${totalGuests} guest${totalGuests === 1 ? '' : 's'} expected · 0 checked in`}</p>
            <p style={{ margin:'2px 0 0', fontSize:'12px', color:'rgba(255,255,255,0.5)' }}>Hosts check guests in on their page; you see the result here.</p>
          </div>
          <div role="tablist" style={{ display:'grid', gridTemplateColumns:'repeat(2, minmax(0, 1fr))', gap:'4px', background:'rgba(255,255,255,0.05)', padding:'4px', borderRadius:'10px', marginBottom:'12px' }}>
            {([['web', `Website · ${webGuests}`], ['ota', `OTA / direct · ${otaGuests}`]] as const).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={bookingSource === k} onClick={() => setBookingSource(k)}
                style={{ height:'36px', border:0, borderRadius:'8px', fontSize:'13px', fontWeight:600, cursor:'pointer', fontFamily:'Inter, sans-serif', background: bookingSource === k ? 'rgba(255,255,255,0.14)' : 'transparent', color: bookingSource === k ? '#fff' : 'rgba(255,255,255,0.7)' }}>{label}</button>
            ))}
          </div>
          {bookingSource === 'web' && (<>
          {/* Website bookings */}
          <div style={{ ...S.card, marginBottom:'16px' }}>
            {bookings.length > 0 && <CheckinCount rows={bookings} />}
            {bookings.length === 0 && <p style={{ fontSize:'13px', color:'rgba(255,255,255,0.35)' }}>No website bookings yet.</p>}
            {bookings.map(b => (
              <div key={b.id} id={`bk-${b.id}`} style={{ borderBottom:'1px solid rgba(255,255,255,0.06)', paddingBottom:'12px', marginBottom:'12px', ...(focusId === b.id ? { outline:'2px solid #FB923C', outlineOffset:'6px', borderRadius:'8px' } : {}) }}>
                <div style={{ display:'flex', justifyContent:'space-between', gap:'8px' }}>
                  <div style={{ minWidth:0 }}>
                    <p style={{ fontWeight:600, fontSize:'14px', color:'#fff' }}>{b.guest_name||b.guest_email}</p>
                    <p style={{ fontSize:'12px', color:'rgba(255,255,255,0.45)', marginTop:'2px' }}>
                      {b.quantity} ticket{b.quantity>1?'s':''}
                      {b.promo_code && ` · ${b.promo_code}`}
                    </p>
                    <ContactLine c={b.contact ?? { whatsapp: b.guest_whatsapp || b.guest_phone || null, email: b.guest_email || null, checkin: null }}/>
                    <BookingFlags b={b} here={peopleHere(b as any)} answer={answerByBooking.get(b.id)} moved={movedFrom(b)} />
                    {attendeeLine(b) && <p style={{ fontSize:'12px', color:'rgba(255,255,255,0.6)', marginTop:'2px' }}>Guests: {attendeeLine(b)}</p>}
                  </div>
                  <div style={{ display:'flex', alignItems:'center', gap:'10px' }}>
                    <p style={{ fontWeight:600, fontSize:'14px', color:'#fff', margin:0 }}>฿{b.total_paid.toLocaleString()}</p>
                    <button title="Change number of guests" onClick={async () => {
                      const n = prompt(`How many guests for ${b.guest_name || 'this booking'}? (now ${b.quantity}) — the amount paid doesn't change.`, String(b.quantity))
                      if (n === null) return
                      const reason = prompt('Reason (optional) — e.g. “+1 friend, paid cash on the night”') ?? ''
                      const res = await fetch('/api/admin/booking-tickets', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ bookingId: b.id, quantity: Number(n), reason }) }).catch(() => null)
                      const j = res ? await res.json().catch(() => ({})) : { error: 'Connection problem' }
                      if (!res?.ok) alert(j.error || 'Could not save.')
                      loadDetail()
                    }} style={{ ...S.btn, ...S.btnGhost, height:'30px', padding:'0 10px', fontSize:'12px' }}>Guests</button>
                    <a href={`/dashboard/booking/bookings/${b.id}`} title="Refund, move, propose a date or credit" style={{ ...S.btn, ...S.btnGhost, height:'30px', padding:'0 10px', fontSize:'12px', display:'inline-flex', alignItems:'center', textDecoration:'none' }}>Change</a>
                  </div>
                </div>
              </div>
            ))}
            <CancelledList rows={cancelledRows.filter(r => r.table === 'bookings')} />
          </div>
          </>)}
          {bookingSource === 'ota' && (<>
          {/* OTA bookings */}
          <div style={{ ...S.card, marginBottom:'16px' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px' }}>
              <p style={{ ...S.label, margin:0 }}>OTA / DIRECT BOOKINGS ({otaGuests} guests)</p>
              <button onClick={() => { closeOtaForm(); setAddingOTA(true) }} style={{ ...S.btn, ...S.btnDanger, height:'30px', padding:'0 12px' }}>+ Add</button>
            </div>
            {addingOTA && (
              <div style={{ background:'rgba(255,255,255,0.03)', borderRadius:'8px', padding:'16px', marginBottom:'16px' }}>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'10px', marginBottom:'10px' }}>
                  <div>
                    <label style={S.label}>SOURCE</label>
                    <select value={otaForm.source} onChange={e => setOtaForm(f=>({...f,source:e.target.value}))} style={S.input}>
                      {['klook','airbnb','getyourguide','viator','eventbrite','direct'].map(s=><option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                  <div>
                    <label style={S.label}>GUEST NAME</label>
                    <input value={otaForm.guest_name} onChange={e=>setOtaForm(f=>({...f,guest_name:e.target.value}))} style={S.input} placeholder="Name"/>
                  </div>
                  <div>
                    <label style={S.label}>GUEST EMAIL (OPTIONAL)</label>
                    <input value={otaForm.guest_email} onChange={e=>setOtaForm(f=>({...f,guest_email:e.target.value}))} style={S.input} placeholder="For confirmed-meetup email"/>
                  </div>
                  <div>
                    <label style={S.label}>TICKETS</label>
                    <input type="number" min="1" value={otaForm.quantity} onChange={e=>setOtaForm(f=>({...f,quantity:parseInt(e.target.value)}))} style={S.input}/>
                  </div>
                  <div>
                    <label style={S.label}>TOTAL (฿)</label>
                    <input type="number" value={otaForm.total_paid} onChange={e=>setOtaForm(f=>({...f,total_paid:e.target.value}))} style={S.input} placeholder="0"/>
                  </div>
                </div>
                <div style={{ display:'flex', gap:'8px' }}>
                  <button onClick={addOTA} disabled={savingForm!==null} style={{ ...S.btn, ...S.btnRed, opacity: savingForm ? 0.6 : 1 }}>{savingForm==='ota' ? 'Saving…' : editingOtaId ? 'Save changes' : 'Save'}</button>
                  <button onClick={closeOtaForm} style={{ ...S.btn, ...S.btnGhost }}>Cancel</button>
                </div>
              </div>
            )}
            {otaBookings.length > 0 && <CheckinCount rows={otaBookings} />}
            {otaBookings.length===0 && !addingOTA && <p style={{ fontSize:'13px', color:'rgba(255,255,255,0.35)' }}>No OTA or direct bookings added.</p>}
            {otaBookings.map(b => (
              <div key={b.id} id={`bk-${b.id}`} style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', gap:'8px', borderBottom:'1px solid rgba(255,255,255,0.06)', paddingBottom:'10px', marginBottom:'10px', ...(focusId === b.id ? { outline:'2px solid #FB923C', outlineOffset:'6px', borderRadius:'8px' } : {}) }}>
                <div style={{ minWidth:0 }}>
                  <p style={{ fontWeight:600, fontSize:'13px', color:'#fff' }}>{b.guest_name||'Guest'}</p>
                  <p style={{ fontSize:'12px', color:'rgba(255,255,255,0.45)', marginTop:'2px' }}>{b.source} · {b.quantity} ticket{b.quantity>1?'s':''}{b.booking_ref ? ` · ${b.booking_ref}` : ''}</p>
                  <ContactLine c={b.contact ?? { whatsapp: null, email: b.guest_email || null, checkin: null }}/>
                  <BookingFlags b={b} here={peopleHere(b as any)} moved={movedFrom(b)} />
                </div>
                <div style={{ display:'flex', alignItems:'center', gap:'10px' }}>
                  <p style={{ fontWeight:600, fontSize:'13px', color:'#fff', margin:0 }}>฿{(b.total_paid||0).toLocaleString()}</p>
                  <a href={`/dashboard/booking/ota_bookings/${b.id}`} title="Refund, move or propose a date" style={{ ...S.btn, ...S.btnGhost, height:'30px', padding:'0 10px', fontSize:'12px', display:'inline-flex', alignItems:'center', textDecoration:'none' }}>Change</a>
                  <button onClick={() => startEditOTA(b)} title="Edit booking" style={{ ...S.btn, ...S.btnGhost, height:'30px', padding:'0 10px', fontSize:'12px' }}>Edit</button>
                  <button onClick={() => deleteOTABooking(b)} title="Remove booking" style={{ ...S.btn, ...S.btnGhost, height:'30px', padding:'0 10px', fontSize:'12px', color:'#EA003A', borderColor:'rgba(234,0,58,0.35)' }}>Remove</button>
                </div>
              </div>
            ))}
            <CancelledList rows={cancelledRows.filter(r => r.table === 'ota_bookings')} />
          </div>
          </>)}
        </>)}

        {/* ── REVIEW: after the night, once the host reports are in ── */}
        {tab === 'review' && reviewReady && review.data && (
          <ReviewTab eventId={localEvent.id} data={review.data} reload={() => { review.reload(); loadDetail(); onUpdate() }} noShows={noShowNames}
            reviewed={reviewed} onReviewed={(on) => saveOpsField({ operation_verdict: on ? 'Reviewed' : 'Completed' })}
            money={{ web: webRev, webGuests, ota: otaRev, otaGuests, vans: vanCost > 0 ? vanCost : null,
              hostFee: hostFeeSet ? localEvent.host_fee_final! : (hostPayExp || null), hostPaid: localEvent.host_payment_status === 'Paid',
              otherExp: totalExp - vanCost - hostPayExp, profit, cameGuests: checkedInGuests }} />
        )}

        {/* ── MONEY: totals, expenses, host payment ── */}
        {tab === 'money' && (<>
        {/* Revenue */}
        <div style={{ ...S.card, marginBottom:'16px' }}>
          <p style={{ ...S.label, marginBottom:'16px' }}>REVENUE</p>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'16px' }}>
            {[
              { label:'Website', val:`฿${webRev.toLocaleString()}`, sub:`${webGuests} guests` },
              { label:'OTA / Direct', val:`฿${otaRev.toLocaleString()}`, sub:`${otaGuests} guests` },
              { label:'Total Revenue', val:`฿${totalRev.toLocaleString()}`, sub:`${totalGuests} total` },
              { label:'Gross Profit', val:`฿${profit.toLocaleString()}`, sub:'after host fee + expenses', color: profit>=0?'#22c55e':'#EA003A' },
            ].map(item => (
              <div key={item.label}>
                <p style={{ ...S.label }}>{item.label}</p>
                <p style={{ fontWeight:700, fontSize:'18px', color: item.color||'#fff', margin:'0 0 2px' }}>{item.val}</p>
                <p style={{ fontSize:'11px', color:'rgba(255,255,255,0.35)' }}>{item.sub}</p>
              </div>
            ))}
          </div>
        </div>

          <Fold title="Expenses" summary={`${expenses.length} item${expenses.length===1?'':'s'} · ฿${totalExp.toLocaleString()}`} open={folds.exp} onToggle={() => toggleFold('exp')}>
          {/* Expenses */}
          <div>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px' }}>
              <p style={{ fontSize:'12px', color:'rgba(255,255,255,0.55)', margin:0 }}>Van, drinks, cover charge and extras for this night.</p>
              <button onClick={()=>{ closeExpForm(); setAddingExp(true) }} style={{ ...S.btn, ...S.btnDanger, height:'30px', padding:'0 12px' }}>+ Add</button>
            </div>
            {addingExp && (
              <div style={{ background:'rgba(255,255,255,0.03)', borderRadius:'8px', padding:'16px', marginBottom:'16px' }}>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'10px', marginBottom:'10px' }}>
                  <div>
                    <label style={S.label}>CATEGORY</label>
                    <select value={expForm.category} onChange={e=>setExpForm(f=>({...f,category:e.target.value}))} style={S.input}>
                      {['van','host_pay','drinks','cover_charge','extra'].map(c=><option key={c} value={c}>{c.replace('_',' ')}</option>)}
                    </select>
                  </div>
                  <div>
                    <label style={S.label}>AMOUNT (฿)</label>
                    <input type="number" value={expForm.amount} onChange={e=>setExpForm(f=>({...f,amount:e.target.value}))} style={S.input} placeholder="0"/>
                  </div>
                  <div style={{ gridColumn:'1/-1' }}>
                    <label style={S.label}>DESCRIPTION</label>
                    <input value={expForm.description} onChange={e=>setExpForm(f=>({...f,description:e.target.value}))} style={S.input} placeholder="Optional note"/>
                  </div>
                </div>
                <div style={{ display:'flex', gap:'8px' }}>
                  <button onClick={addExpense} disabled={savingForm!==null} style={{ ...S.btn, ...S.btnRed, opacity: savingForm ? 0.6 : 1 }}>{savingForm==='exp' ? 'Saving…' : editingExpId ? 'Save changes' : 'Save'}</button>
                  <button onClick={closeExpForm} style={{ ...S.btn, ...S.btnGhost }}>Cancel</button>
                </div>
              </div>
            )}
            {expenses.length===0 && !addingExp && <p style={{ fontSize:'13px', color:'rgba(255,255,255,0.35)' }}>No expenses logged.</p>}
            {expenses.map(e => (
              <div key={e.id} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:'8px', borderBottom:'1px solid rgba(255,255,255,0.06)', paddingBottom:'10px', marginBottom:'10px' }}>
                <div>
                  <p style={{ fontWeight:600, fontSize:'13px', color:'#fff', textTransform:'capitalize' }}>{e.category.replace('_',' ')}</p>
                  {e.description && <p style={{ fontSize:'12px', color:'rgba(255,255,255,0.45)', marginTop:'2px' }}>{e.description}</p>}
                </div>
                <div style={{ display:'flex', alignItems:'center', gap:'10px' }}>
                  <p style={{ fontWeight:600, fontSize:'13px', color:'#EA003A', margin:0 }}>฿{e.amount.toLocaleString()}</p>
                  <button onClick={() => startEditExpense(e)} title="Edit expense" style={{ ...S.btn, ...S.btnGhost, height:'30px', padding:'0 10px', fontSize:'12px' }}>Edit</button>
                  <button onClick={() => deleteExpense(e)} title="Delete expense" style={{ ...S.btn, ...S.btnGhost, height:'30px', padding:'0 10px', fontSize:'12px', color:'#EA003A', borderColor:'rgba(234,0,58,0.35)' }}>Delete</button>
                </div>
              </div>
            ))}
          </div>
          </Fold>

          <Fold title="Host payment" summary={localEvent.host_payment_status} summaryColor={localEvent.host_payment_status === 'Paid' ? '#6EE7B7' : '#FCD34D'} open={folds.hostPay} onToggle={() => toggleFold('hostPay')}>
            {/* Host fee */}
            <div>
                          <p style={{ fontSize:'12px', color:'rgba(255,255,255,0.45)', marginBottom:'10px' }}>
                Suggested fee for {checkedInGuests} checked-in guest{checkedInGuests!==1?'s':''}: <strong style={{color:'#fff'}}>฿{suggestedFee.toLocaleString()}</strong>
              </p>
              <div style={{ display:'flex', gap:'8px', marginBottom:'10px' }}>
                <input type="number" value={hostFeeInput} onChange={e=>setHostFeeInput(e.target.value)} onBlur={saveHostFee} style={{...S.input, flex:1}} placeholder="Final fee (฿)"/>
                <button onClick={() => useSuggestedFee(suggestedFee)} style={{ ...S.btn, ...S.btnGhost, whiteSpace:'nowrap' }}>Use suggested</button>
              </div>
              <div style={{ display:'flex', gap:'8px', alignItems:'center' }}>
                <select value={localEvent.host_payment_status} onChange={e => saveOpsField({ host_payment_status: e.target.value })} style={{...S.input, flex:1}}>
                  <option value="Not calculated">Not calculated</option>
                  <option value="Calculated">Calculated</option>
                  <option value="Paid">Paid</option>
                </select>
              </div>
              {localEvent.host_payment_status !== 'Paid' && (
                <div style={{ marginTop:'12px', paddingTop:'12px', borderTop:'1px solid rgba(255,255,255,0.08)' }}>
                  <p style={{ fontSize:'12px', color:'rgba(255,255,255,0.45)', marginBottom:'8px' }}>Pay host: fee above + this night's van and drinks, saved in one step.</p>
                  <div style={{ display:'flex', gap:'8px', marginBottom:'8px' }}>
                    <input type="number" min={0} value={payVan} onChange={e=>setPayVan(e.target.value)} style={{...S.input, flex:1}} placeholder="Van / taxi (฿)"/>
                    <input type="number" min={0} value={payDrinks} onChange={e=>setPayDrinks(e.target.value)} style={{...S.input, flex:1}} placeholder="Drinks (฿)"/>
                  </div>
                  <label style={{ display:'flex', alignItems:'center', gap:'8px', fontSize:'12px', color:'rgba(255,255,255,0.7)', marginBottom:'10px', cursor:'pointer' }}>
                    <input type="checkbox" checked={payPersonal} onChange={e=>setPayPersonal(e.target.checked)}/>
                    Paid on personal card (I hosted / paid the van myself)
                  </label>
                  <button onClick={() => markHostPaid(suggestedFee)} style={{ ...S.btn, ...S.btnRed, width:'100%' }}>Pay host</button>
                </div>
              )}
            </div>
          </Fold>
        </>)}
      </div>

      {confirmModal && (
        <ConfirmModal
          title={confirmModal.title}
          message={confirmModal.message}
          confirmLabel={confirmModal.confirmLabel}
          onConfirm={confirmModal.onConfirm}
          onCancel={() => setConfirmModal(null)}
        />
      )}
    </div>
  )
}

// ── Main Dashboard ──────────────────────────────────────────
export default function Dashboard() {
  const [activeTab, setActiveTab] = useState<'mission'|'calendar'|'bookings'|'operations'>('mission')
  const [myName, setMyName] = useState<string|null>(null)
  // Deep link from Mission Control: /dashboard?night=<id>&date=YYYY-MM-DD opens that night's panel.
  const [openNightId, setOpenNightId] = useState<string|null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  // Links from the menu on other pages: /dashboard?tab=bookings | operations
  // Re-read on every change of the address, so links from Mission Control
  // (same page, new ?night= / ?tab=) work without a reload.
  const searchParams = useSearchParams()
  const searchKey = searchParams?.toString() ?? ''
  useEffect(() => {
    const q = new URLSearchParams(searchKey)
    const t = q.get('tab')
    if (t === 'calendar' || t === 'bookings' || t === 'operations') setActiveTab(t)
    const night = q.get('night'), date = q.get('date')
    if (night) {
      const bk = q.get('booking')
      if (bk) panelFocus.booking = bk
      if (t === 'plan' || t === 'bookings' || t === 'money' || t === 'review') panelFocus.tab = t
      setActiveTab('calendar')
      setOpenNightId(night)
      if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) { setCalYear(Number(date.slice(0, 4))); setCalMonth(Number(date.slice(5, 7)) - 1) }
    }
  }, [searchKey])

  // The /dashboard layout redirects hosts ('staff') on a full page load,
  // but an in-app link (e.g. "Back" on the scanner) navigates client-side
  // and skips the layout. Send a host back to their own view here too; the
  // data routes behind this page are owner/admin-only regardless.
  useEffect(() => {
    fetch('/api/admin/session', { cache: 'no-store' })
      .then(r => r.ok ? r.json() : null)
      .then(s => { if (s?.role === 'staff') window.location.replace('/dashboard/host'); else setMyName(s?.displayName ?? null) })
      .catch(() => {})
  }, [])
  const [calYear, setCalYear] = useState(new Date().getFullYear())
  const [calMonth, setCalMonth] = useState(new Date().getMonth())
  const [events, setEvents] = useState<EventDate[]>([])
  const [selectedEvent, setSelectedEvent] = useState<EventDate|null>(null)
  // "Add a night" (Nov 2026): the empty upcoming day that was tapped.
  const [addNightDate, setAddNightDate] = useState<string|null>(null)
  useEffect(() => { if (selectedEvent) setAddNightDate(null) }, [selectedEvent])
  const [loading, setLoading] = useState(false)


  const loadEvents = useCallback(async () => {
    setLoading(true)
    const start = `${calYear}-${String(calMonth+1).padStart(2,'0')}-01`
    const end = `${calYear}-${String(calMonth+1).padStart(2,'0')}-${new Date(calYear,calMonth+1,0).getDate()}`
    // Deterministic order: open events first, then oldest-created within a
    // date/slug tie, so which event a day's dot/pill defaults to never
    // depends on Postgres's unordered-scan return order (was the root
    // cause of a real bug: Sept 1 New in Bangkok + a long-closed legacy
    // Solo Night both fall on the same date, and an unordered fetch
    // happened to return the closed one first).
    const res = await fetch(`/api/admin/dashboard/events?start=${start}&end=${end}`)
    const data = await res.json().catch(() => ({} as any))
    setEvents(data.events||[])
    setLoading(false)
  }, [calYear, calMonth])
  useEffect(() => {
    if (!openNightId) return
    const ev = events.find(e => e.id === openNightId)
    if (ev) {
      setSelectedEvent(ev); setOpenNightId(null)
      // Clear ?night= so the same Mission Control link works again next time.
      window.history.replaceState(null, '', '/dashboard?tab=calendar')
    }
  }, [events, openNightId])

  useEffect(() => { loadEvents() }, [loadEvents])


  // Build calendar grid
  const firstDow = new Date(calYear, calMonth, 1).getDay()
  const offset = (firstDow + 6) % 7 // Mon-start
  const daysInMonth = new Date(calYear, calMonth+1, 0).getDate()
  const today = new Date(); today.setHours(0,0,0,0)

  // Group events by date
  const eventsByDate: Record<string, EventDate[]> = {}
  events.forEach(e => {
    if (!eventsByDate[e.event_date]) eventsByDate[e.event_date] = []
    eventsByDate[e.event_date].push(e)
  })

  function prevMonth() {
    if (calMonth===0) { setCalMonth(11); setCalYear(y=>y-1) }
    else setCalMonth(m=>m-1)
    setSelectedEvent(null)
  }
  function nextMonth() {
    if (calMonth===11) { setCalMonth(0); setCalYear(y=>y+1) }
    else setCalMonth(m=>m+1)
    setSelectedEvent(null)
  }

  const nightColors: Record<string,string> = {
    'solo-night': '#7C3AED',
    'new-in-bangkok': '#2563EB',
    'nomad-nights': '#0891B2',
    'girls-night': '#DB2777',
    '30plus-night': '#D97706',
    'tgif': '#059669',
    'club-crawl': '#0891B2',
    'saturday-signature': '#EA003A',
    'lgbtplus-night': '#7C3AED',
  }

  return (
    <div style={S.page}>
      {/* Nav — stacks into 3 rows (branding / tabs / month nav) under the
          sm breakpoint, exactly one row above it (unchanged desktop
          layout). Layout props (display/direction/align/justify/gap/height)
          live in the className, not inline style, because an inline style
          always wins over a class for the same property — keeping them
          inline would silently defeat the sm: breakpoint overrides. */}
      <div className="flex flex-col gap-3 py-3 px-4 sm:h-14 sm:flex-row sm:items-center sm:justify-between sm:gap-0 sm:py-0 sm:px-6" style={{ background:'rgba(26,0,21,0.98)', borderBottom:'1px solid rgba(255,255,255,0.06)' }}>
        <div className="flex items-center justify-between sm:block">
          <a href="/dashboard" aria-label="Dashboard home" style={{ display:'flex', alignItems:'center' }}><img src="/images/bcc-logo.png" alt="Bangkok Club Crawl" style={{ height: '40px', width: 'auto', display: 'block' }} /></a>
          {/* Mobile: one ☰ menu instead of a long row of buttons (Nov 2026). */}
          <button type="button" className="sm:hidden" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(o => !o)}
            style={{ ...S.btn, ...S.btnGhost, padding:'0 12px', fontSize:'18px', lineHeight:1 }}>
            {menuOpen ? '✕' : '☰'}
          </button>
        </div>
        {menuOpen && (
          <div className="sm:hidden" style={{ display:'grid', gap:'4px', padding:'8px', borderRadius:'10px', background:'rgba(255,255,255,0.04)', border:'1px solid rgba(255,255,255,0.08)' }}>
            {(['mission','calendar','bookings','operations'] as const).map(tab => (
              <button key={tab} onClick={() => { setActiveTab(tab); setMenuOpen(false) }} style={{
                ...S.btn, ...(activeTab===tab ? S.btnRed : S.btnGhost), justifyContent:'flex-start', width:'100%', textAlign:'left',
              }}>
                {tab === 'mission' ? '🛰️ Mission Control' : tab === 'calendar' ? '📅 Calendar' : tab === 'bookings' ? '📋 Bookings' : '📊 Operations'}
              </button>
            ))}
            {([['/dashboard/bokun','🔄 Bókun'],['/dashboard/leads','📨 Leads'],['/dashboard/products','🧩 Products'],['/dashboard/reports','📝 Reports'],['/dashboard/commissions','💸 Commission'],['/dashboard/host','🎤 Host view'],['/dashboard/team','👥 Team']] as const).map(([href,label]) => (
              <Link key={href} href={href} style={{ ...S.btn, ...S.btnGhost, display:'flex', alignItems:'center', textDecoration:'none', width:'100%' }}>{label}</Link>
            ))}
          </div>
        )}
        <div className="hidden sm:flex flex-wrap items-center gap-2">
          {(['mission','calendar','bookings','operations'] as const).map(tab => (
            <button key={tab} onClick={() => setActiveTab(tab)} style={{
              ...S.btn,
              ...(activeTab===tab ? S.btnRed : S.btnGhost),
              textTransform:'capitalize',
            }}>
              {tab === 'mission' ? '🛰️ Mission Control' : tab === 'calendar' ? '📅 Calendar' : tab === 'bookings' ? '📋 Bookings' : '📊 Operations'}
            </button>
          ))}
          <Link href="/dashboard/products" style={{ ...S.btn, ...S.btnGhost, display:'inline-flex', alignItems:'center', textDecoration:'none' }}>
            🧩 Products
          </Link>
          <Link href="/dashboard/host" style={{ ...S.btn, ...S.btnGhost, display:'inline-flex', alignItems:'center', textDecoration:'none' }}>
            🎤 Host view
          </Link>
          <Link href="/dashboard/team" style={{ ...S.btn, ...S.btnGhost, display:'inline-flex', alignItems:'center', textDecoration:'none' }}>
            👥 Team
          </Link>
          <Link href="/dashboard/leads" style={{ ...S.btn, ...S.btnGhost, display:'inline-flex', alignItems:'center', textDecoration:'none' }}>
            📨 Leads
          </Link>
          <Link href="/dashboard/bokun" style={{ ...S.btn, ...S.btnGhost, display:'inline-flex', alignItems:'center', textDecoration:'none' }}>
            🔄 Bókun
          </Link>
          <Link href="/dashboard/reports" style={{ ...S.btn, ...S.btnGhost, display:'inline-flex', alignItems:'center', textDecoration:'none' }}>
            📝 Reports
          </Link>
          <Link href="/dashboard/commissions" style={{ ...S.btn, ...S.btnGhost, display:'inline-flex', alignItems:'center', textDecoration:'none' }}>
            💸 Commission
          </Link>
        </div>
        <div className={`${activeTab === 'mission' ? 'hidden' : 'flex'} items-center justify-center gap-3`}>
          <button onClick={prevMonth} style={{ ...S.btn, ...S.btnGhost, padding:'0 12px' }}>‹</button>
          <span style={{ fontWeight:600, fontSize:'15px', minWidth:'140px', textAlign:'center' }}>{MONTH_NAMES[calMonth]} {calYear}</span>
          <button onClick={nextMonth} style={{ ...S.btn, ...S.btnGhost, padding:'0 12px' }}>›</button>
        </div>
      </div>

      {/* Calendar Tab */}
      {activeTab === 'mission' && <MissionControl name={myName} />}

      {activeTab === 'calendar' && (
        <div
          className="px-2 py-3 sm:px-6 sm:py-6"
          style={{
            // Reserves room for the fixed-position EventPanel on desktop
            // (420px + margin). On any viewport under ~440px wide this calc()
            // alone goes negative — invalid, and the actual cause of the
            // reported "calendar needs landscape" overflow. CSS max() floors
            // it at 280px (comfortably fits a 7-column grid) without changing
            // the desktop value at all, since calc(100% - 440px) is already
            // well above 280px on any screen wide enough to show the panel
            // beside the calendar in the first place.
            maxWidth: selectedEvent ? 'max(280px, calc(100% - 440px))' : '900px',
            margin:'0 auto',
            transition:'max-width 0.2s',
          }}
        >
          {/* Day labels */}
          <div style={{ display:'grid', gridTemplateColumns:'repeat(7,1fr)', gap:'4px', marginBottom:'6px' }}>
            {DAY_LABELS.map(d => (
              <div key={d} className="py-1 sm:py-2" style={{ textAlign:'center', fontWeight:600, fontSize:'11px', color:'rgba(255,255,255,0.30)' }}>{d}</div>
            ))}
          </div>

          {/* Calendar grid — compact dots-only on mobile (native month-
              overview density: date number + small colored dots per event,
              no names), the original name-labeled pills unchanged from the
              sm breakpoint up. Both variants are always in the DOM; only
              className (hidden / sm:hidden) picks which one paints, so
              there's no client-only media-query state and no hydration
              mismatch. */}
          <div style={{ display:'grid', gridTemplateColumns:'repeat(7,1fr)', gap:'4px' }}>
            {/* Empty offset cells */}
            {Array.from({length:offset}).map((_,i) => <div key={`e${i}`} />)}

            {/* Day cells */}
            {Array.from({length:daysInMonth}).map((_,i) => {
              const day = i+1
              const dateStr = `${calYear}-${String(calMonth+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`
              const dayEvents = eventsByDate[dateStr] || []
              // A closed, still-Pending-verdict event has never had any real
              // operational activity — treat it as legacy noise on mobile's
              // tiny dot row rather than an equal, normal-weight selectable
              // event. Anything open, or anything a human has touched (verdict
              // moved off the default), stays fully prominent. Reused from the
              // same signal Stage 9l's Host Operations filter already uses
              // (operation_verdict !== 'Pending') — no new query, only fields
              // already loaded here.
              const prominentEvents = dayEvents.filter(ev => ev.is_open || ev.operation_verdict !== 'Pending')
              const legacyEvents = dayEvents.filter(ev => !ev.is_open && ev.operation_verdict === 'Pending')
              // Mobile shows legacy dots only when there's nothing prominent
              // that day, so a day is never silently empty; desktop pills are
              // unaffected (still list every event, unchanged).
              const mobileDayEvents = prominentEvents.length > 0 ? prominentEvents : legacyEvents
              const isPast = new Date(dateStr+'T00:00:00') < today
              const isToday = new Date(dateStr+'T00:00:00').toDateString() === today.toDateString()
              const isSelected = selectedEvent?.event_date === dateStr

              return (
                <div
                  key={day}
                  className="min-h-[40px] sm:min-h-[80px] p-1 sm:p-2"
                  style={{
                    borderRadius:'10px',
                    background: isSelected ? 'rgba(234,0,58,0.10)' : isToday ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.02)',
                    border: isSelected ? '1px solid rgba(234,0,58,0.40)' : isToday ? '1px solid rgba(234,0,58,0.25)' : '1px solid rgba(255,255,255,0.05)',
                    cursor: dayEvents.length > 0 || !isPast ? 'pointer' : 'default',
                    opacity: isPast ? 0.5 : 1,
                    transition:'all 0.15s',
                  }}
                  onClick={() => {
                    // Fallback for a tap that lands on the cell but not on a
                    // specific dot/pill (e.g. the day number, empty space).
                    // Deterministic now that dayEvents is ordered open-first:
                    // prefers the prominent/open event over a closed legacy
                    // one instead of whatever Postgres happened to return
                    // first.
                    const fallback = prominentEvents[0] || dayEvents[0]
                    if (fallback) setSelectedEvent(fallback)
                    // Empty upcoming day: add a Club Crawl night here.
                    else if (!isPast) { setSelectedEvent(null); setAddNightDate(dateStr) }
                  }}
                >
                  {/* Day number */}
                  <div className="mb-0.5 sm:mb-1.5" style={{
                    fontWeight: isToday ? 700 : 400,
                    fontSize:'13px',
                    color: isToday ? '#EA003A' : 'rgba(255,255,255,0.60)',
                    textAlign:'center',
                  }}>{day}</div>

                  {/* Mobile: dots only, no names/text. Each dot is its own
                      event_dates record and independently tappable (was the
                      bug: only the whole cell was clickable, always opening
                      dayEvents[0] no matter which dot you touched). Legacy
                      (closed + never-touched) events only appear here when
                      there's nothing prominent that day. */}
                  {mobileDayEvents.length > 0 && (
                    <div className="flex sm:hidden" style={{ justifyContent:'center', flexWrap:'wrap', gap:'3px' }}>
                      {mobileDayEvents.map(ev => (
                        <div
                          key={ev.id}
                          onClick={e => { e.stopPropagation(); setSelectedEvent(ev) }}
                          // Invisible padded wrapper gives a real finger-sized
                          // tap target around the small visible dot inside it.
                          style={{ padding:'6px', margin:'-6px' }}
                        >
                          <div
                            style={{
                              width: ev.is_open ? '6px' : '4px',
                              height: ev.is_open ? '6px' : '4px',
                              borderRadius:'50%',
                              background: ev.is_open ? (nightColors[ev.night_slug]||'#EA003A') : 'transparent',
                              border: ev.is_open ? 'none' : '1px solid rgba(255,255,255,0.30)',
                              opacity: ev.is_open ? 1 : 0.6,
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Desktop: full name-labeled pills, unchanged */}
                  <div className="hidden sm:block">
                    {dayEvents.map(ev => (
                      <div
                        key={ev.id}
                        onClick={e => { e.stopPropagation(); setSelectedEvent(ev) }}
                        style={{
                          background: ev.is_open ? (nightColors[ev.night_slug]||'#EA003A') : 'rgba(255,255,255,0.10)',
                          borderRadius:'4px',
                          padding:'2px 6px',
                          fontSize:'10px',
                          fontWeight:600,
                          color: ev.is_open ? '#fff' : 'rgba(255,255,255,0.40)',
                          marginBottom:'3px',
                          whiteSpace:'nowrap',
                          overflow:'hidden',
                          textOverflow:'ellipsis',
                          cursor:'pointer',
                        }}
                      >
                        {ev.is_open ? '' : '✕ '}{ev.night_name.split(' ')[0]}
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>

          {/* Legend — compacted on mobile (smaller gap/padding) only; the
              swatch shape/labels are untouched (still the original square
              pills, not the new mobile dots) since the desktop legend
              doesn't need to change beyond spacing. Color meaning unchanged. */}
          <div className="flex flex-wrap gap-2 mt-4 p-3 sm:gap-3 sm:mt-6 sm:p-4" style={{ background:'rgba(255,255,255,0.02)', borderRadius:'10px', border:'1px solid rgba(255,255,255,0.05)' }}>
            {/* Current night types only (Nov 2026); older themes keep their colour on past dates. */}
            {([['tgif','TGIF'],['saturday-signature','Signature Night'],['club-crawl','Bangkok Club Crawl']] as const).map(([slug,name]) => {
              const color = nightColors[slug]
              return (
                <div key={slug} style={{ display:'flex', alignItems:'center', gap:'6px' }}>
                  <div style={{ width:'10px', height:'10px', borderRadius:'3px', background:color, flexShrink:0 }} />
                  <span style={{ fontSize:'11px', color:'rgba(255,255,255,0.40)' }}>{name}</span>
                </div>
              )
            })}
            <div style={{ display:'flex', alignItems:'center', gap:'6px' }}>
              <div style={{ width:'10px', height:'10px', borderRadius:'3px', background:'rgba(255,255,255,0.10)', border:'1px solid rgba(255,255,255,0.20)', flexShrink:0 }} />
              <span style={{ fontSize:'11px', color:'rgba(255,255,255,0.40)' }}>Closed</span>
            </div>
          </div>
        </div>
      )}

      {/* Bookings Tab */}
      {activeTab === 'bookings' && (
        <div style={{ padding:'24px', maxWidth:'900px', margin:'0 auto' }}>
          <BookingsTab />
          <div style={{ marginTop:'32px' }}><OtaImport /></div>
        </div>
      )}

      {activeTab === 'operations' && (
        <div style={{ maxWidth:'1100px', margin:'0 auto', padding:'20px 16px 60px' }}>
          <p style={{ ...S.eyebrow, marginBottom:'4px' }}>OPERATIONS SHEET</p>
          <h2 style={{ fontWeight:600, fontSize:'20px', margin:'0 0 16px' }}>Every event: host, route, guests, money</h2>
          <OperationsSheet palette={OPS_PALETTE} eventHref={r => `/operator/manage/events/${r.id}`} />
        </div>
      )}

      {/* Add a night on an empty day */}
      {addNightDate && activeTab==='calendar' && (
        <AddNightPanel
          date={addNightDate}
          onClose={() => setAddNightDate(null)}
          onCreated={async (ev) => {
            setAddNightDate(null)
            await loadEvents()
            setSelectedEvent(ev)
          }}
        />
      )}

      {/* Day panel */}
      {selectedEvent && activeTab==='calendar' && (
        <DayPanel
          key={selectedEvent.id + (/booking=|tab=review/.test(searchKey) ? searchKey : '')}
          event={selectedEvent}
          onClose={() => setSelectedEvent(null)}
          onUpdate={loadEvents}
        />
      )}
    </div>
  )
}
