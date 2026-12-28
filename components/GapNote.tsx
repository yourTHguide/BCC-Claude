// What another night costs compared with the guest's booking (lib/priceGap.ts).
const baht = (n: number) => `฿${Math.round(n ?? 0).toLocaleString('en-US')}`
const PAY = { bg: 'rgba(251,191,36,0.12)', line: 'rgba(251,191,36,0.55)', fg: '#FCD34D' }
const BACK = { bg: 'rgba(16,185,129,0.12)', line: 'rgba(110,231,183,0.5)', fg: '#6EE7B7' }

export const gapShort = (n: { pay?: number; credit?: number }) => (n.pay ? `+${baht(n.pay)}` : n.credit ? `−${baht(n.credit)}` : '')
export const gapColor = (n: { pay?: number }) => (n.pay ? PAY.fg : BACK.fg)

/** `now` = the move happens straight away; otherwise the team confirms first. */
export function GapNote({ night, quantity, now }: { night: { pay?: number; credit?: number }; quantity: number; now: boolean }) {
  if (!night.pay && !night.credit) return null
  const c = night.pay ? PAY : BACK
  const group = quantity > 1 ? ` for your ${quantity} tickets` : ''
  return (
    <div role="status" style={{ background: c.bg, border: `1px solid ${c.line}`, borderRadius: '12px', padding: '12px 14px', marginTop: '10px' }}>
      <b style={{ display: 'block', fontSize: '15px', color: '#fff' }}>{night.pay ? `This night costs ${baht(night.pay)} more${group}` : `This night costs ${baht(night.credit!)} less${group}`}</b>
      <span style={{ display: 'block', fontSize: '13px', color: 'rgba(255,255,255,0.78)', marginTop: '3px', lineHeight: 1.45 }}>
        {night.pay
          ? now ? 'Pay the difference to join. Your booking only moves once you’ve paid.' : 'We’ll check it for you, then email you a link to pay the difference.'
          : `We’ll keep ${baht(night.credit!)} as credit for your next night, valid for 12 months.`}
      </span>
    </div>
  )
}
export const moveLabel = (n: { pay?: number; credit?: number } | undefined, now: boolean, plain: string) =>
  !n ? plain : n.pay ? (now ? `Pay ${baht(n.pay)} and move` : 'Ask for this night') : n.credit ? (now ? `Move and keep ${baht(n.credit)} credit` : 'Ask for this night') : plain
