// Bangkok Club Crawl — founder-confirmed operating terms (Phase 2, 17 Nov 2026).
//
// The ONE place guest-facing BCC terms live, so the homepage FAQ, /weekends,
// the night pages, the booking calendar's pre-payment summary, the
// booking-success page and the "tonight is confirmed" email can't drift apart
// again. BCC only — BEST Nightlife Thailand, New in Bangkok and Single Meet
// Club have their own terms and must not import this.
//
// Copy only. Prices, event times and availability still come from the
// database / checkout (lib/pricing.ts, /api/events, /api/create-checkout);
// nothing here is used to compute a charge or gate a booking.
//
// Deliberately NOT stated anywhere (not approved yet): an end time, a
// venue-substitution policy, no-show or removal penalties, rescheduling fees,
// tax/fee treatment, and the currency the guest's card is charged in.

export const BCC_TERMS = {
  days: 'Every Friday and Saturday',
  startTime: '9:30 PM',
  meetingArea: 'Sukhumvit Soi 11, Bangkok',
  meetingNote:
    'The exact meeting venue depends on the night’s route — it’s confirmed in your booking instructions and the event WhatsApp group.',

  priceLabel: '฿1,200',
  priceNote:
    '฿1,200 per person is our special price when you book directly with Bangkok Club Crawl. Third-party booking platforms may charge a different price.',

  shots: '3–4 complimentary shots during the night',
  noFullDrinks: 'No complimentary full-sized drinks are included.',
  // The one disclosure on /book, next to Book Now (founder wording).
  drinkShort: 'At least one drink purchase is required at each venue, paid separately.',
  drinkRule:
    'Each guest is required to purchase at least one drink at every venue. Drinks purchased at the venues are not included in your ticket.',

  lateArrival: [
    'Please arrive on time — the night starts at 9:30 PM.',
    'Running late? Let your host know in the event WhatsApp group chat.',
    'After 10:20 PM, you must contact your host directly through the WhatsApp group.',
    'Late joining can’t be guaranteed once the night is underway, because your host stays with the group. We aren’t able to offer individual pickups or transfers.',
  ],
  lateArrivalShort:
    'Running late? Message your host in the event WhatsApp group. After 10:20 PM you must contact your host there directly — late joining can’t be guaranteed once the group has moved on.',

  minimumGroup:
    'Each night needs a minimum of 5 guests. If fewer than 5 are booked, we decide at 7:00 PM on the night whether it goes ahead. When a night runs two vans, the second van needs at least 4 guests; we confirm it by 8:00 PM, and if it doesn’t run you choose a full refund or a move to another available date.',
  organizerCancellation:
    'If we cancel a night (or a van), you choose a full refund, a move to another available date, or credit for a future night. Credit is valid for 12 months and can be refunded on request any time before you use it. If we don’t hear from you within 48 hours, we keep your payment as credit for you.',
  guestCancellation:
    'Tickets are non-refundable, subject to applicable consumer protection law. If we cancel the night, you can choose a full refund. Up to 7 days before your night you can turn your booking into credit for a future night (valid 12 months) in My account; inside 7 days, credit is on request.',
  rescheduling:
    'Up to 7 days before your night you can move your booking yourself in My account to any night on sale with room for your group. Inside 7 days, moving is on request and depends on availability.',
  thirdParty:
    'Booked through a third-party platform? That platform’s cancellation and amendment terms apply.',

  transport:
    'Venues within 300–500 m of each other we walk together (a few minutes); for anything further, transport is arranged for the group.',
  age: 'Minimum age 20. Valid photo ID required.',
  dressCode: 'Smart casual, suited to upscale nightlife venues.',
  dressCodeNotPermitted: 'Please skip tank tops, sportswear, flip-flops, sandals and elephant pants.',
} as const

export const BCC_INCLUDED_SUMMARY =
  'Four curated nightlife venues, local hosts, group transport between venues and arranged venue entry'

// What's Included above — founder-confirmed (Phase 2 decisions, 17 Nov 2026):
// four curated venues, local hosts, group transportation, arranged venue
// entry, 3–4 complimentary shots. No VIP/priority claims, drink deals or
// cover charges (there is no DJ/venue cover charge for BCC guests).

// Group size wording (founder: usually one van and ~10–12 guests; a second
// van may be added on busier nights). Never state a fixed cap or guarantee.
export const BCC_GROUP_SIZE = 'Small groups — usually around 10–12 guests'

