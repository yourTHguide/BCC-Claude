// Pure pieces of the guest answers (types, labels): safe for the browser.

export const RECENT_H = 48

export type AnswerState = 'waiting' | 'chosen' | 'done'
export type Tone = 'grey' | 'orange' | 'green' | 'blue'
export interface Answer {
  optionId: string; bookingId: string; eventId: string
  guestName: string; quantity: number; totalPaid: number
  reason: string; state: AnswerState; choice: string | null; resolution: string | null
  byGuest: boolean            // settled by the guest's own tap (not by you or the 48 h rule)
  proposedDate: string | null; wantedDate: string | null; wantedEventId: string | null; note: string | null
  sentAt: string; chosenAt: string | null; resolvedAt: string | null
  hoursLeft: number | null    // until it becomes credit (waiting only)
  link: string; phone: string | null
  flag: string; tone: Tone    // e.g. "Wants a refund · ฿3,600"
}

const baht = (n: number) => `฿${Math.round(n ?? 0).toLocaleString('en-US')}`
export function shortDate(d: string | null | undefined): string {
  if (!d) return ''
  const [y, m, day] = d.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

// The one-line flag for an answer. Pure, so it is tested on its own.
export function answerFlag(a: Pick<Answer, 'state' | 'choice' | 'resolution' | 'byGuest' | 'reason' | 'proposedDate' | 'wantedDate' | 'totalPaid' | 'hoursLeft'>): { flag: string; tone: Tone } {
  if (a.state === 'waiting') {
    const what = a.proposedDate ? `${a.reason === 'date_proposal' ? 'Proposed' : 'Suggested'} ${shortDate(a.proposedDate)}` : a.reason === 'owner_choice' ? 'Choice link sent' : 'Options sent'
    return { flag: `🕒 ${what} · no answer yet${a.hoursLeft != null ? ` · credit in ${a.hoursLeft} h` : ''}`, tone: 'grey' }
  }
  if (a.state === 'chosen') {
    if (a.choice === 'refund') return { flag: `🟠 Wants a refund · ${baht(a.totalPaid)}`, tone: 'orange' }
    if (a.choice === 'move') return { flag: `🟠 Wants to move${a.wantedDate ? ` to ${shortDate(a.wantedDate)}` : ' (see note)'}`, tone: 'orange' }
    if (a.choice === 'credit') return { flag: `🟠 Chose credit · ${baht(a.totalPaid)}`, tone: 'orange' }
    return { flag: '🟠 Answered', tone: 'orange' }
  }
  if (a.resolution === 'moved') return { flag: a.byGuest ? `✅ Accepted ${shortDate(a.wantedDate ?? a.proposedDate)} · moved` : `✅ Moved to ${shortDate(a.wantedDate ?? a.proposedDate)}`, tone: 'green' }
  if (a.resolution === 'refunded') return { flag: `✅ Refunded · ${baht(a.totalPaid)}`, tone: 'green' }
  if (a.resolution === 'credited') return { flag: a.byGuest ? `💳 Chose credit · ${baht(a.totalPaid)}` : `💳 Kept as credit · ${baht(a.totalPaid)}`, tone: 'green' }
  return { flag: '✅ Settled', tone: 'green' }
}

