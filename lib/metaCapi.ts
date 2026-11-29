import { createHash } from 'crypto'
import { META_PIXEL_ID } from '@/lib/consentConfig'

// Meta Conversions API (server-side events).
//
// Sends an event straight from our server to the BEST dataset, with the
// guest's contact details SHA-256 hashed (Meta's "advanced matching"), so
// Meta can match the booking to a real Facebook/Instagram account even when
// the browser pixel is blocked. Paired with the browser pixel event through
// the same event_id, so Meta counts the booking once.
//
// Disabled (silently no-op) unless META_CAPI_ACCESS_TOKEN is set. Never
// throws: a Meta outage must never affect a booking.
//
// Env:
//   META_CAPI_ACCESS_TOKEN     Events Manager → dataset → Settings → Conversions API → Generate access token
//   META_CAPI_TEST_EVENT_CODE  optional; routes events to the Test events tab (remove after testing)
//   META_GRAPH_VERSION         optional; defaults to v23.0

const GRAPH_VERSION = process.env.META_GRAPH_VERSION || 'v23.0'

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function hashed(value: string | null | undefined): string[] | undefined {
  const v = (value ?? '').trim().toLowerCase()
  return v ? [sha256(v)] : undefined
}

// Meta wants digits with country code, no leading zeros or '+'. Guests enter
// WhatsApp numbers "with country code"; a local Thai number (0XXXXXXXXX) is
// converted to 66XXXXXXXXX.
export function normalizePhone(raw: string | null | undefined): string | null {
  let d = (raw ?? '').replace(/\D/g, '')
  if (!d) return null
  if (d.startsWith('00')) d = d.slice(2)
  if (d.length === 10 && d.startsWith('0')) d = `66${d.slice(1)}`
  return d.length >= 8 && d.length <= 15 ? d : null
}

export function splitName(full: string | null | undefined): { first: string | null; last: string | null } {
  const parts = (full ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!parts.length) return { first: null, last: null }
  return { first: parts[0], last: parts.length > 1 ? parts[parts.length - 1] : null }
}

export interface CapiUserData {
  email?: string | null
  phone?: string | null
  fullName?: string | null
  fbp?: string | null
  fbc?: string | null
  clientIp?: string | null
  userAgent?: string | null
}

export interface CapiEvent {
  eventName: 'Purchase' | 'InitiateCheckout'
  eventId: string
  eventTime?: number // unix seconds
  eventSourceUrl: string
  user: CapiUserData
  custom: Record<string, unknown>
}

export function buildCapiPayload(ev: CapiEvent) {
  const { first, last } = splitName(ev.user.fullName)
  const user_data: Record<string, unknown> = {
    em: hashed(ev.user.email),
    ph: hashed(normalizePhone(ev.user.phone)),
    fn: hashed(first),
    ln: hashed(last),
    external_id: hashed(ev.user.email),
    fbp: ev.user.fbp || undefined,
    fbc: ev.user.fbc || undefined,
    client_ip_address: ev.user.clientIp || undefined,
    client_user_agent: ev.user.userAgent || undefined,
  }
  for (const k of Object.keys(user_data)) if (user_data[k] === undefined) delete user_data[k]

  const body: Record<string, unknown> = {
    data: [
      {
        event_name: ev.eventName,
        event_time: ev.eventTime ?? Math.floor(Date.now() / 1000),
        event_id: ev.eventId,
        event_source_url: ev.eventSourceUrl,
        action_source: 'website',
        user_data,
        custom_data: ev.custom,
      },
    ],
  }
  if (process.env.META_CAPI_TEST_EVENT_CODE) body.test_event_code = process.env.META_CAPI_TEST_EVENT_CODE
  return body
}

export async function sendCapiEvent(ev: CapiEvent): Promise<boolean> {
  const token = process.env.META_CAPI_ACCESS_TOKEN
  if (!token) return false
  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${META_PIXEL_ID}/events?access_token=${encodeURIComponent(token)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildCapiPayload(ev)),
        signal: AbortSignal.timeout(5000),
      }
    )
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      console.error(`Meta CAPI ${ev.eventName} ${ev.eventId} failed: ${res.status} ${text.slice(0, 300)}`)
      return false
    }
    return true
  } catch (err: any) {
    console.error(`Meta CAPI ${ev.eventName} ${ev.eventId} error: ${err?.message ?? err}`)
    return false
  }
}
