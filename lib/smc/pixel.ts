// Meta Pixel events for Single Meet Club.
//
// SMC shares the BEST pixel (302051565703286) with BCC, so every SMC event
// carries the same content_id / content_name. That lets Meta separate SMC
// from BCC: an "SMC Purchase" custom conversion can match
// Purchase where content_ids contains "smc" (or content_name contains
// "Single Meet Club").
//
// window.fbq is only defined once the consent manager has loaded the pixel on
// a production host, so these calls are inert on previews, localhost, or for
// visitors who declined tracking.

export const SMC_PIXEL_CONTENT_ID = 'smc'
export const SMC_PIXEL_CONTENT_NAME = 'Single Meet Club'

type Fbq = (...args: unknown[]) => void

function fbq(): Fbq | undefined {
  if (typeof window === 'undefined') return undefined
  return (window as unknown as { fbq?: Fbq }).fbq
}

function baseParams(value: number, quantity: number) {
  return {
    content_ids: [SMC_PIXEL_CONTENT_ID],
    content_name: SMC_PIXEL_CONTENT_NAME,
    content_type: 'product',
    content_category: 'Nightlife Event',
    currency: 'THB',
    value,
    num_items: quantity,
  }
}

export function trackSmcInitiateCheckout(value: number, quantity: number): void {
  fbq()?.('track', 'InitiateCheckout', baseParams(value, quantity))
}

// Fires Purchase once per Stripe Checkout Session (sessionStorage guard
// survives a refresh of the confirmation page). eventID is the booking
// reference so a future server-side (Conversions API) Purchase for the same
// booking can be de-duplicated against this browser event.
export function trackSmcPurchase(opts: {
  sessionId: string
  reference: string
  value: number
  quantity: number
}): void {
  const f = fbq()
  if (!f) return
  const key = `smc_purchase_fired_${opts.sessionId}`
  try {
    if (sessionStorage.getItem(key) === '1') return
  } catch {
    /* storage unavailable: fire anyway */
  }
  f('track', 'Purchase', baseParams(opts.value, opts.quantity), { eventID: `smc_${opts.reference}` })
  try {
    sessionStorage.setItem(key, '1')
  } catch {
    /* ignore */
  }
}
