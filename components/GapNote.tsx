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
  const group = quantity > 1 ? ` for ${quantity} tickets` : ''
  return (
    <div role="status" style={{ background: c.bg, border: `1px solid ${c.line}`, borderRadius: '12px', padding: '12px 14px', marginTop: '10px', fontSize: '15px', fontWeight: 600, color: '#fff' }}>
      {night.pay ? `${baht(night.pay)} more${group}${now ? '' : ', paid once we confirm'}` : `${baht(night.credit!)} back as credit${group}`}
    </div>
  )
}
export const moveLabel = (n: { pay?: number; credit?: number } | undefined, now: boolean, plain: string) =>
  !n ? plain : !now ? 'Ask for this night' : n.pay ? `Pay ${baht(n.pay)} and move` : n.credit ? `Move and keep ${baht(n.credit)} credit` : plain
