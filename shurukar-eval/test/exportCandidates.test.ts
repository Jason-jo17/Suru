/**
 * The read-only export for the ShuruKar platform's prefill.
 * Run: npx tsx test/exportCandidates.test.ts
 */
import assert from 'node:assert/strict'
import {
  ANSWER_IDS,
  MAX_LIMIT,
  WindowLimiter,
  checkExportKey,
  decodeCursor,
  encodeCursor,
  exportCandidate,
  labelsOf,
  parseLimit,
  parseSince,
  type CandidateForExport,
} from '../src/lib/export/candidates'
import { normalizeEmail, toE164 } from '../src/lib/ingest/contact'
import { config } from '../src/middleware'

let failures = 0
function test(name: string, fn: () => void) {
  try {
    fn()
    console.log(`  pass  ${name}`)
  } catch (err) {
    failures++
    console.log(`  FAIL  ${name}`)
    console.log(`        ${(err as Error).message.split('\n')[0]}`)
  }
}

const KEY = 'export-key-0123456789abcdef'
const candidate: CandidateForExport = {
  id: 'c1',
  externalId: 'REG-001',
  state: 'Bihar',
  district: 'Gaya',
  block: 'Bodh Gaya',
  persona: 'student',
  declaredStage: 'idea',
  language: 'hi',
  consentAt: new Date('2026-09-30T10:00:00Z'),
  updatedAt: new Date('2026-10-06T00:00:00Z'),
  contact: { phone: '+919876543210', email: 'asha@example.in', phoneVerifiedAt: null, emailVerifiedAt: null },
  responses: [
    { fieldId: 'name', value: 'Asha Kumari' },
    { fieldId: 'problem_solution', value: 'Dry storage for grain' },
    { fieldId: 'team_size', value: 'With a team of 3' },
    { fieldId: 'persona', value: 'Student' },
    { fieldId: 'validation_done', value: '  ' },
    { fieldId: 'not_a_field', value: 'dropped' },
  ],
  assessments: [
    {
      band: 'promising', scenario: 'A', needsHuman: false, flags: '["thin_market"]',
      explanation: '["Lived the problem"]', createdAt: new Date('2026-10-05T00:00:00Z'), layaRunId: 'r1',
      distillerVersion: 'd3', questionSetVersion: 'qs-2026-10', reviewerDecision: 'advance',
      reviewedAt: new Date('2026-10-06T00:00:00Z'),
    },
  ],
  layaAnswers: JSON.stringify({ founder_proximity: { choice: 'lived', probabilities: { lived: 0.6 } }, paying: { value: 'none' }, junk: 3 }),
}

console.log('\nExport key\n')
test('a missing or short configured key keeps the export closed', () => {
  assert.equal(checkExportKey(KEY, undefined), 'not_configured')
  assert.equal(checkExportKey('short', 'short'), 'not_configured')
})
test('only the exact key opens it', () => {
  assert.equal(checkExportKey(KEY, KEY), 'ok')
  assert.equal(checkExportKey(null, KEY), 'wrong')
  assert.equal(checkExportKey(KEY.slice(0, -1) + 'X', KEY), 'wrong')
  assert.equal(checkExportKey(KEY + 'x', KEY), 'wrong')
})
test('the reviewer sign-in does not apply to the export route, and still applies to the CSV export', () => {
  const re = new RegExp(`^${config.matcher[0]}$`)
  assert.equal(re.test('/api/export/candidates'), false)
  assert.equal(re.test('/api/export'), true)
  assert.equal(re.test('/candidates/c1'), true)
})

console.log('\nRecords\n')
test('ids, times, consent and language', () => {
  const row = exportCandidate(candidate)
  assert.equal(row.id, 'c1')
  assert.equal(row.external_id, 'REG-001')
  assert.equal(row.updated_at, '2026-10-06T00:00:00.000Z')
  assert.equal(row.consent_at, '2026-09-30T10:00:00.000Z')
  assert.equal(row.language, 'hi')
})
test('contact carries the name, phone and email, and null verification', () => {
  assert.deepEqual(exportCandidate(candidate).contact, {
    name: 'Asha Kumari', phone: '+919876543210', email: 'asha@example.in',
    phone_verified_at: null, email_verified_at: null,
  })
  const none = exportCandidate({ ...candidate, contact: null }).contact
  assert.equal(none.phone, null)
  assert.equal(none.email, null)
})
test('answers hold every field id except name, null when unanswered', () => {
  const { answers } = exportCandidate(candidate)
  assert.deepEqual(Object.keys(answers).sort(), [...ANSWER_IDS].sort())
  assert.equal('name' in answers, false)
  assert.equal(answers.problem_solution, 'Dry storage for grain')
  assert.equal(answers.persona, 'Student') // the form's own answer wins over the slug column
  assert.equal(answers.state, 'Bihar') // filled from the candidate row
  assert.equal(answers.validation_done, null) // blank is unanswered
  assert.equal(answers.monthly_income, null)
  assert.equal((answers as Record<string, unknown>).not_a_field, undefined)
})
test('the latest assessment, in the agreed fields only', () => {
  assert.deepEqual(exportCandidate(candidate).assessment, {
    scenario: 'A', band: 'promising', labels: { founder_proximity: 'lived', paying: 'none' },
    flags: ['thin_market'], needs_human: false, explanation: ['Lived the problem'],
    scored_at: '2026-10-05T00:00:00.000Z', distiller_version: 'd3', question_set_version: 'qs-2026-10',
  })
})
test('the review is the decision and its time, never the note', () => {
  assert.deepEqual(exportCandidate(candidate).review, { decision: 'advance', reviewed_at: '2026-10-06T00:00:00.000Z' })
  const a = { ...candidate.assessments[0], reviewerDecision: null, reviewedAt: null }
  assert.equal(exportCandidate({ ...candidate, assessments: [a] }).review, null)
  assert.equal(JSON.stringify(exportCandidate(candidate)).includes('note'), false)
})
test('a candidate never scored exports with assessment and review null', () => {
  const row = exportCandidate({ ...candidate, assessments: [], layaAnswers: null })
  assert.equal(row.assessment, null)
  assert.equal(row.review, null)
})
test('unreadable label JSON gives no labels', () => {
  assert.deepEqual(labelsOf('{oops'), {})
  assert.deepEqual(labelsOf(null), {})
})

console.log('\nParameters\n')
test('since: missing is the start, a bad date is refused', () => {
  assert.equal(parseSince(null)!.getTime(), 0)
  assert.equal(parseSince('2026-10-01T00:00:00Z')!.toISOString(), '2026-10-01T00:00:00.000Z')
  assert.equal(parseSince('last tuesday'), null)
})
test('limit: default and cap are 500; zero, negatives and words are refused', () => {
  assert.equal(parseLimit(null), MAX_LIMIT)
  assert.equal(parseLimit('50'), 50)
  assert.equal(parseLimit('5000'), MAX_LIMIT)
  assert.equal(parseLimit('0'), null)
  assert.equal(parseLimit('-1'), null)
  assert.equal(parseLimit('ten'), null)
})
test('the cursor round-trips and rejects anything it did not make', () => {
  const c = { at: new Date('2026-10-06T00:00:00.123Z'), id: 'ckabc' }
  assert.deepEqual(decodeCursor(encodeCursor(c)), c)
  assert.equal(decodeCursor('not-a-cursor'), null)
  assert.equal(decodeCursor(Buffer.from('2026-10-06|').toString('base64url')), null)
})
test('the limiter stops an address after its quota and resets after the window', () => {
  const l = new WindowLimiter(2, 1000)
  assert.equal(l.allow('a', 0), true)
  assert.equal(l.allow('a', 1), true)
  assert.equal(l.allow('a', 2), false)
  assert.equal(l.allow('b', 2), true)
  assert.equal(l.allow('a', 1001), true)
})

console.log('\nContact normalisation\n')
test('Indian numbers in the usual spellings become E.164', () => {
  for (const s of ['9876543210', '98765 43210', '+91-98765-43210', '09876543210', '919876543210', '+91 9876543210'])
    assert.equal(toE164(s), '+919876543210', s)
})
test('numbers that cannot be read are null, not guessed', () => {
  for (const s of ['', '12345', '1234567890', 'n/a', '+12']) assert.equal(toE164(s), null, s)
  assert.equal(toE164('+44 20 7946 0958'), '+442079460958')
})
test('emails are lower-cased, and junk is null', () => {
  assert.equal(normalizeEmail('  Asha.K@Example.IN '), 'asha.k@example.in')
  assert.equal(normalizeEmail('asha at example'), null)
  assert.equal(normalizeEmail('a@b.in, c@d.in'), null)
  assert.equal(normalizeEmail(undefined), null)
})

console.log(failures === 0 ? '\nall passed\n' : `\n${failures} failed\n`)
if (failures > 0) process.exit(1)
