import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FakeDb } from './helpers/fakeDb'
import { answerFlag, loadAnswers } from '../lib/nightAnswers'
import { completeIfReportsIn } from '../lib/nightStatus'

const base = { byGuest: false, reason: 'date_proposal', proposedDate: '2027-01-03', wantedDate: null, totalPaid: 3600, hoursLeft: 31, choice: null, resolution: null }

test('answer flags say what the guest did', () => {
  assert.equal(answerFlag({ ...base, state: 'waiting' }).flag, '🕒 Proposed 3 Jan · no answer yet · credit in 31 h')
  assert.deepEqual(answerFlag({ ...base, state: 'chosen', choice: 'refund' }), { flag: '🟠 Wants a refund · ฿3,600', tone: 'orange' })
  assert.equal(answerFlag({ ...base, state: 'done', resolution: 'moved', byGuest: true }).flag, '✅ Accepted 3 Jan · moved')
  assert.equal(answerFlag({ ...base, state: 'done', resolution: 'credited', byGuest: false }).flag, '💳 Kept as credit · ฿3,600')
})

test('loads open answers and ones settled in the last 48 h only', async () => {
  const db = new FakeDb()
  const now = new Date('2026-12-22T12:00:00Z')
  db.tables.event_dates = [{ id: 'n1', event_date: '2026-12-20' }, { id: 'n2', event_date: '2027-01-03' }]
  db.tables.bookings = [{ id: 'b1', guest_name: 'Ann', quantity: 2, total_paid: 3600 }, { id: 'b2', guest_name: 'Max', quantity: 1, total_paid: 1800 }, { id: 'b3', guest_name: 'Old', quantity: 1, total_paid: 1800 }]
  db.tables.booking_options = [
    { id: 'o1', booking_id: 'b1', event_id: 'n1', token: 't1', reason: 'night_short', sent_at: '2026-12-21T12:00:00Z', choice: 'refund', chosen_at: '2026-12-22T11:00:00Z', status: 'chosen' },
    { id: 'o2', booking_id: 'b2', event_id: 'n1', token: 't2', reason: 'date_proposal', proposed_event_id: 'n2', sent_at: '2026-12-21T12:00:00Z', status: 'resolved', resolution: 'moved', resolved_at: '2026-12-22T10:00:00Z', resolved_note: 'by guest accepted the new date' },
    { id: 'o3', booking_id: 'b3', event_id: 'n1', token: 't3', reason: 'night_short', sent_at: '2026-12-10T12:00:00Z', status: 'resolved', resolution: 'credited', resolved_at: '2026-12-12T10:00:00Z' },
  ]
  const a = await loadAnswers(db as any, { eventIds: ['n1'], now })
  assert.deepEqual(a.map((x) => [x.guestName, x.flag]), [['Ann', '🟠 Wants a refund · ฿3,600'], ['Max', '✅ Accepted 3 Jan · moved']])
})

test('a night turns Completed once every host has reported, never from Cancelled', async () => {
  const db = new FakeDb()
  db.tables.event_dates = [{ id: 'n1', operation_verdict: 'Operation Confirmed', host_assigned: 'Guide', host_assigned_2: 'Ben' }, { id: 'n2', operation_verdict: 'Cancelled / Rescheduled', host_assigned: 'Guide' }]
  db.tables.host_reports = [{ event_id: 'n1', host_name: 'Guide', status: 'submitted' }, { event_id: 'n2', host_name: 'Guide', status: 'submitted' }]
  assert.equal(await completeIfReportsIn(db as any, 'n1'), false)
  db.tables.host_reports.push({ event_id: 'n1', host_name: 'Ben', status: 'submitted' })
  assert.equal(await completeIfReportsIn(db as any, 'n1'), true)
  assert.equal(db.tables.event_dates[0].operation_verdict, 'Completed')
  assert.equal(await completeIfReportsIn(db as any, 'n2'), false)
})
