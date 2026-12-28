import { escapeHtml } from '@/lib/hostReports'
import { formatEventDateLong } from '@/lib/dates'
import { bccEmailLogo, BCC_BUTTON_BG } from '@/emails/brandLogo'

// "Pay the difference and move" (lib/upgrades.ts). Same look as booking-options.
export interface UpgradeEmailInput {
  guestName: string | null
  fromNight: string; fromDate: string
  toNight: string; toDate: string
  quantity: number
  price: number   // the new night, all guests
  amount: number  // difference to pay
  deadline: string
  link: string
  message?: string | null
  chooseUrl?: string | null // they picked it from a choice link: back to the options
}
const baht = (n: number) => `฿${Math.round(n).toLocaleString('en-US')}`

/** "Tue 29 Dec, 6:00 PM" in Bangkok time. */
export function deadlineLabel(iso: string): string {
  const d = new Date(iso)
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short' }).format(d).replace(',', '')
  const time = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Bangkok', hour: 'numeric', minute: '2-digit' }).format(d)
  return `${day}, ${time}`
}
export const upgradeEmailSubject = (i: Pick<UpgradeEmailInput, 'toNight' | 'amount'>) => `Move to ${i.toNight}? Pay ${baht(i.amount)} to confirm`

export function generateUpgradeEmail(i: UpgradeEmailInput): string {
  const first = (i.guestName ?? '').trim().split(/\s+/)[0] || 'there'
  const cell = 'padding:6px 0;font-size:15px;color:#fff'
  const row = (l: string, v: string, s = '') => `<tr><td style="${cell};${s}">${l}</td><td align="right" style="${cell};${s}">${v}</td></tr>`
  return `<!doctype html><html><body style="margin:0;background:#0D000A;font-family:Inter,Arial,sans-serif">
  <div style="max-width:560px;margin:0 auto;padding:28px 20px">
    <div style="background:#1A0015;border:1px solid rgba(255,255,255,0.06);border-radius:16px;padding:28px 24px;color:rgba(255,255,255,0.85);font-size:15px;line-height:1.6">
      ${bccEmailLogo()}
      <p>Hi ${escapeHtml(first)},</p>
      <p>Good news! We can move your booking from ${escapeHtml(i.fromNight)} on ${escapeHtml(formatEventDateLong(i.fromDate))} to <strong>${escapeHtml(i.toNight)} on ${escapeHtml(formatEventDateLong(i.toDate))}</strong>.</p>
      ${i.message ? `<p style="padding:12px 14px;border-radius:10px;background:rgba(255,255,255,0.06)">${escapeHtml(i.message)}</p>` : ''}
      <table width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;padding:10px 16px;border-radius:12px;background:rgba(255,255,255,0.06)">
        ${row(`${escapeHtml(i.toNight)}, ${i.quantity} guest${i.quantity === 1 ? '' : 's'}`, baht(i.price))}
        ${row('Covered by your booking', `−${baht(i.price - i.amount)}`)}
        ${row('To pay', baht(i.amount), 'font-size:18px;font-weight:700;border-top:1px solid rgba(255,255,255,0.16)')}
      </table>
      <p>We’re holding your spot until <strong>${escapeHtml(deadlineLabel(i.deadline))}</strong> (Bangkok time).</p>
      <a href="${i.link}" style="display:inline-block;margin:6px 0;padding:14px 22px;border-radius:10px;font-weight:600;font-size:15px;text-decoration:none;${BCC_BUTTON_BG};color:#fff">Pay ${baht(i.amount)} and move</a>
      <p style="font-size:14px;margin-top:16px">${i.chooseUrl ? `Changed your mind? <a href="${i.chooseUrl}" style="color:#fff">Choose something else</a>.` : `Prefer to keep ${escapeHtml(formatEventDateLong(i.fromDate))}? You don’t need to do anything. Your booking stays as it is.`}</p>
      <p style="font-size:13px;color:rgba(255,255,255,0.6);margin-top:22px">Questions? Reply here or message us on WhatsApp.</p>
    </div>
  </div></body></html>`
}
