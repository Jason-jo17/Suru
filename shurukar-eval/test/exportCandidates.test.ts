/**
 * The read-only export for the ShuruKar platform's prefill.
 * Run: npx tsx test/exportCandidates.test.ts
 */
import assert from 'node:assert/strict'
import {
  WindowLimiter,
  checkExportKey,
  exportCandidate,
  labelsOf,
  nextCursor,
  parseSince,
  type CandidateForExport,
} from '../src/lib/export/candidates'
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
  persona: 'Student',
  declaredStage: 'idea',
  createdAt: new Date('2026-10-01T00:00:00Z'),
  responses: [
    { fieldId: 'name', value: 'Asha Kumari' },
    { fieldId: 'problem_solution', value: 'Dry storage for grain' },
    { fieldId: 'team_size', value: 'With a team of 3' },
    { fieldId: 'district', value: 'Gaya' },
    { fieldId: 'not_a_field', value: 'dropped' },
  ],
  assessments: [
    {
      id: 'a1', band: 'promising', founderProblem: 70, problemSolution: 55, solutionMarket: null, scenario: 'A',
      needsHuman: false, confidence: 0.8, flags: '["thin_market"]', explanation: '["Lived the problem"]',
      createdAt: new Date('2026-10-05T00:00:00Z'), layaRunId: 'r1',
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

console.log('\nRows\n')
test('registration fields by stable id; unknown ids are dropped; no contact details', () => {
  const row = exportCandidate(candidate)
  assert.equal(row.externalId, 'REG-001')
  assert.equal(row.fields.name, 'Asha Kumari')
  assert.equal(row.fields.problem_solution, 'Dry storage for grain')
  assert.equal(row.fields.state, 'Bihar')
  assert.equal(row.fields.declared_stage, 'idea')
  assert.equal((row.fields as Record<string, string>).not_a_field, undefined)
  assert.equal(row.email, null)
  assert.equal(row.phone, null)
})
test('the latest assessment comes with its band, scores and labels', () => {
  const a = exportCandidate(candidate).assessment!
  assert.equal(a.band, 'promising')
  assert.deepEqual(a.flags, ['thin_market'])
  assert.deepEqual(a.explanation, ['Lived the problem'])
  assert.deepEqual(a.labels, { founder_proximity: 'lived', paying: 'none' })
  assert.equal(a.assessed_at, '2026-10-05T00:00:00.000Z')
})
test('a candidate never scored exports with assessment null', () => {
  assert.equal(exportCandidate({ ...candidate, assessments: [], layaAnswers: null }).assessment, null)
})
test('unreadable label JSON gives no labels', () => {
  assert.deepEqual(labelsOf('{oops'), {})
  assert.deepEqual(labelsOf(null), {})
})
test('the cursor is the newest change seen', () => {
  assert.equal(nextCursor([candidate]), '2026-10-05T00:00:00.000Z')
  assert.equal(nextCursor([]), null)
})
test('since: missing is the start, a bad date is refused', () => {
  assert.equal(parseSince(null)!.getTime(), 0)
  assert.equal(parseSince('2026-10-01T00:00:00Z')!.toISOString(), '2026-10-01T00:00:00.000Z')
  assert.equal(parseSince('last tuesday'), null)
})
test('the limiter stops an address after its quota and resets after the window', () => {
  const l = new WindowLimiter(2, 1000)
  assert.equal(l.allow('a', 0), true)
  assert.equal(l.allow('a', 1), true)
  assert.equal(l.allow('a', 2), false)
  assert.equal(l.allow('b', 2), true)
  assert.equal(l.allow('a', 1001), true)
})

console.log(failures === 0 ? '\nall passed\n' : `\n${failures} failed\n`)
if (failures > 0) process.exit(1)
