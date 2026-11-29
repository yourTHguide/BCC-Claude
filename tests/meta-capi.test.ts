// Meta Conversions API payload (pure, no network).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { buildCapiPayload, normalizePhone, sendCapiEvent, splitName } from '../lib/metaCapi.ts'

const h = (v: string) => createHash('sha256').update(v).digest('hex')

test('phone: digits with country code; Thai local 0XXXXXXXXX becomes 66XXXXXXXXX', () => {
  assert.equal(normalizePhone('+66 81 234 5678'), '66812345678')
  assert.equal(normalizePhone('081-234-5678'), '66812345678')
  assert.equal(normalizePhone('0044 7700 900123'), '447700900123')
  assert.equal(normalizePhone('123'), null)
  assert.equal(normalizePhone(null), null)
})

test('name split: first and last, lowercased', () => {
  assert.deepEqual(splitName('  Anna  Maria SMITH '), { first: 'anna', last: 'smith' })
  assert.deepEqual(splitName('Cher'), { first: 'cher', last: null })
})

test('payload hashes contact details, keeps fbp/fbc/ip/ua raw, omits empties', () => {
  const body: any = buildCapiPayload({
    eventName: 'Purchase',
    eventId: 'smc_SMC-ABC123',
    eventTime: 1800000000,
    eventSourceUrl: 'https://bestnightlifethailand.com/single-meet-club/confirmation',
    user: { email: ' Guest@Example.com ', phone: '+66 81 234 5678', fullName: 'Anna Smith', fbp: 'fb.1.1.2', userAgent: 'UA' },
    custom: { value: 400, currency: 'THB' },
  })
  const ev = body.data[0]
  assert.equal(ev.event_name, 'Purchase')
  assert.equal(ev.event_id, 'smc_SMC-ABC123')
  assert.equal(ev.action_source, 'website')
  assert.deepEqual(ev.user_data.em, [h('guest@example.com')])
  assert.deepEqual(ev.user_data.ph, [h('66812345678')])
  assert.deepEqual(ev.user_data.fn, [h('anna')])
  assert.deepEqual(ev.user_data.ln, [h('smith')])
  assert.equal(ev.user_data.fbp, 'fb.1.1.2')
  assert.equal(ev.user_data.client_user_agent, 'UA')
  assert.ok(!('fbc' in ev.user_data))
  assert.ok(!('client_ip_address' in ev.user_data))
  assert.equal(ev.custom_data.value, 400)
})

test('no access token: sends nothing and reports false', async () => {
  delete process.env.META_CAPI_ACCESS_TOKEN
  assert.equal(
    await sendCapiEvent({ eventName: 'Purchase', eventId: 'x', eventSourceUrl: 'https://x', user: {}, custom: {} }),
    false
  )
})
