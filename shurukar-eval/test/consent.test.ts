/**
 * Consent from a registration export row.
 * Run: npx tsx test/consent.test.ts
 *
 * The ShuruKar form has no consent question. The programme's rule (decided
 * 2026-12-30): a registration whose form Status is "Submitted" is the founder's
 * consent to share it with the ShuruKar platform, dated by its submission time.
 */
import assert from 'node:assert/strict'
import { consentFrom, parseExportTime } from '../src/lib/ingest/consent'
import { extractMeta } from '../src/lib/ingest/fieldMap'

const NOW = new Date('2026-12-30T10:00:00Z')
let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('an explicit consent date wins over everything', () => {
  const at = consentFrom({ consent_at: '2026-11-01T08:00:00Z', form_status: 'In progress' }, NOW)
  assert.equal(at?.toISOString(), '2026-11-01T08:00:00.000Z')
})

test('a submitted form is consent, dated by its submitted-at time', () => {
  const at = consentFrom({ form_status: 'Submitted', timestamp: '2026-11-02T09:30:00Z', started_at: '2026-11-01T09:00:00Z' }, NOW)
  assert.equal(at?.toISOString(), '2026-11-02T09:30:00.000Z')
})

test('a submitted form without a submitted-at time falls back to its start time', () => {
  const at = consentFrom({ form_status: 'submitted ', started_at: '2026-11-01T09:00:00Z' }, NOW)
  assert.equal(at?.toISOString(), '2026-11-01T09:00:00.000Z')
})

test('a submitted form with no time at all is dated at import', () => {
  assert.equal(consentFrom({ form_status: 'SUBMITTED' }, NOW)?.toISOString(), NOW.toISOString())
})

test('a form the founder did not submit is not consent', () => {
  for (const status of ['In progress', 'Draft', 'Stage 1 — Quick Registration', '', 'Not submitted']) {
    assert.equal(consentFrom({ form_status: status, started_at: '2026-11-01T09:00:00Z' }, NOW), null, status)
  }
  assert.equal(consentFrom({}, NOW), null)
})

test('the form stage column saying Submitted also counts', () => {
  // Some exports say "Submitted" in Stage (the screen reached) rather than in Status.
  const at = consentFrom({ form_status: '', form_stage: 'Submitted', started_at: '2026-11-01T09:00:00Z' }, NOW)
  assert.equal(at?.toISOString(), '2026-11-01T09:00:00.000Z')
})

test('an unreadable explicit consent date does not count, and does not block the submitted rule', () => {
  assert.equal(consentFrom({ consent_at: 'yes' }, NOW), null)
  const at = consentFrom({ consent_at: 'yes', form_status: 'Submitted', started_at: '2026-11-01T09:00:00Z' }, NOW)
  assert.equal(at?.toISOString(), '2026-11-01T09:00:00.000Z')
})

test('export times: ISO, and Indian day-first dates read as IST', () => {
  assert.equal(parseExportTime('2026-11-02T09:30:00Z')?.toISOString(), '2026-11-02T09:30:00.000Z')
  assert.equal(parseExportTime('2026-11-02 15:00:00')?.toISOString(), '2026-11-02T09:30:00.000Z')
  assert.equal(parseExportTime('02/11/2026 15:00')?.toISOString(), '2026-11-02T09:30:00.000Z')
  assert.equal(parseExportTime('02-11-2026, 3:00 PM')?.toISOString(), '2026-11-02T09:30:00.000Z')
  assert.equal(parseExportTime('2/11/2026')?.toISOString(), '2026-11-01T18:30:00.000Z')
  assert.equal(parseExportTime(''), null)
  assert.equal(parseExportTime('not a date'), null)
  assert.equal(parseExportTime('31/02/2026'), null)
})

test('the registration export columns reach the consent rule through extractMeta', () => {
  const meta = extractMeta({ 'Registration ID': 'R1', Status: 'Submitted', 'Started at': '2026-11-01T09:00:00Z', Phone: '9812345678' })
  assert.equal(consentFrom(meta, NOW)?.toISOString(), '2026-11-01T09:00:00.000Z')
})

console.log(`\n${passed} passed`)
