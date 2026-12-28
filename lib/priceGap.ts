// The price difference when a guest changes night (owner, 29 Dec 2026):
// a dearer night → they pay the difference; a cheaper one → it's kept as
// credit. Pure, so every screen and route uses the same numbers.
export const MIN_CHARGE = 20 // Stripe's smallest THB charge

export interface Gap { pay: number; credit: number }
export const NO_GAP: Gap = { pay: 0, credit: 0 }

/** Totals for the whole group. `paid` = card + credit already on the booking.
 *  Both the two nights' prices and what was really paid must agree, so a guest
 *  who booked with a discount never pays extra for a night at the same price,
 *  and never gets back more than they overpaid. */
export function priceGap(i: { fromPrice: number | null; toPrice: number | null; quantity: number; paid: number }): Gap {
  if (i.toPrice == null || i.toPrice <= 0) return NO_GAP
  const byPaid = Math.round(i.toPrice * i.quantity - i.paid)
  const byList = i.fromPrice != null && i.fromPrice > 0 ? Math.round((i.toPrice - i.fromPrice) * i.quantity) : byPaid
  if (byPaid > 0 && byList > 0) { const pay = Math.min(byPaid, byList); return { pay: pay >= MIN_CHARGE ? pay : 0, credit: 0 } }
  if (byPaid < 0 && byList < 0) return { pay: 0, credit: Math.min(-byPaid, -byList) }
  return NO_GAP
}
