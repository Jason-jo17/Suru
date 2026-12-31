/**
 * The "All founders" view: the game and the registration, matched by phone.
 * Run: npx tsx test/founders.test.ts
 */
import assert from 'node:assert/strict'
import { formatPhone, phoneFromSlug, phoneKey, phoneSlug } from '../src/lib/founders/phone'
import { countFounders, filterFounders, mergeFounders, parseFounderFilters, type RegistrationFounder } from '../src/lib/founders/merge'
import { FOUNDERS_CSV_HEADER, TEAM_CSV_HEADER, csvCell, foundersToCsv, istTime, teamCsv } from '../src/lib/founders/csv'
import type { GameFounder } from '../src/lib/game/client'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const game = (over: Partial<GameFounder> = {}): GameFounder => ({
  name: 'Asha Devi', phone: '+919800000001', phoneVerified: true, email: '', businessName: 'Kheti', businessType: 'Sells to people (B2C)',
  sector: 'Agriculture', stage: 'Idea', signedUpAt: '2026-12-05T09:00:00.000Z', lastActiveAt: '2026-12-06T09:00:00.000Z',
  phasesDone: 3, phasesTotal: 8, gameStatus: 'Playing or stopped', gameStatusKey: 'playing', gamesPlayed: 1,
  state: 'Bihar', district: 'Patna', runId: 'r1', readiness: 42,
  track: { track: 'A', programme: 'Shuruaat', lane: null, confidence: 0.8, needsHuman: false, startModule: 'Module 1' },
  ...over,
})
const reg = (over: Partial<RegistrationFounder> = {}): RegistrationFounder => ({
  candidateId: 'c1', name: 'Asha', phone: '9800000001', email: 'asha@example.in', state: 'Bihar', district: 'Gaya', block: 'Bodh Gaya',
  persona: 'Student', declaredStage: 'Idea', band: 'promising', track: 'B', trackConfidence: 0.6, createdAt: '2026-11-01T09:00:00.000Z',
  decision: null, reviewedBy: null, reviewedAt: null, ...over,
})

test('phone numbers written any common way read as one key', () => {
  for (const raw of ['9800000001', '09800000001', '919800000001', '+91 98000 00001', '+91-98000-00001']) {
    assert.equal(phoneKey(raw), '+919800000001', raw)
  }
  assert.equal(phoneKey('12345'), null)
  assert.equal(phoneKey(''), null)
  assert.equal(phoneKey(null), null)
  assert.equal(phoneKey('+447700900123'), '+447700900123')
  assert.equal(phoneSlug('+919800000001'), '919800000001')
  assert.equal(phoneFromSlug('919800000001'), '+919800000001')
  assert.equal(phoneFromSlug('../etc'), null)
  assert.equal(formatPhone('+919800000001'), '+91 98000 00001')
})

test('one founder in both is one row with both halves; the game track wins; the registration decision is kept', () => {
  const rows = mergeFounders(
    [game(), game({ name: 'Ravi', phone: '+919800000002', signedUpAt: '2026-12-10T00:00:00.000Z', track: null })],
    [reg({ decision: 'advance', reviewedBy: 'Meera', reviewedAt: '2026-12-20T00:00:00.000Z' }), reg({ candidateId: 'c2', name: 'Sita', phone: '9800000003' })],
    [{ phone: '+919800000002', decision: 'hold', note: 'call back', reviewedBy: 'Arun', reviewedAt: '2026-12-21T00:00:00.000Z' }],
  )
  assert.equal(rows.length, 3)
  const asha = rows.find((r) => r.phone === '+919800000001')!
  assert.equal(asha.source, 'both')
  assert.equal(asha.name, 'Asha') // the registration's name first
  assert.equal(asha.email, 'asha@example.in')
  assert.equal(asha.district, 'Gaya')
  assert.equal(asha.track, 'A') // the game saw how they played
  assert.equal(asha.firstSeenAt, '2026-11-01T09:00:00.000Z')
  assert.deepEqual(asha.review, { decision: 'advance', reviewedBy: 'Meera', reviewedAt: '2026-12-20T00:00:00.000Z', kept: 'registration' })
  assert.equal(asha.slug, '919800000001')

  const ravi = rows.find((r) => r.phone === '+919800000002')!
  assert.equal(ravi.source, 'game')
  assert.equal(ravi.registration, null)
  assert.equal(ravi.review.decision, 'hold')
  assert.equal(ravi.review.kept, 'game')

  const sita = rows.find((r) => r.phone === '+919800000003')!
  assert.equal(sita.source, 'registration')
  assert.equal(sita.track, 'B')
  // newest first
  assert.deepEqual(rows.map((r) => r.name), ['Ravi', 'Asha', 'Sita'])
  assert.deepEqual(countFounders(rows), { all: 3, both: 1, game: 1, registration: 1, reviewed: 2, advance: 1, hold: 1, needs_info: 0 })
})

test('nobody goes missing: a registration with no phone, two registrations on one number, a game founder with no phone', () => {
  const rows = mergeFounders(
    [game(), game({ name: 'No Phone', phone: null })],
    [reg({ phone: null, candidateId: 'c9' }), reg({ candidateId: 'c1' }), reg({ candidateId: 'c2' })],
  )
  assert.equal(rows.length, 4) // three registrations and the game founder with no phone
  assert.equal(rows.filter((r) => r.source === 'both').length, 1) // the game half goes with one registration only
  assert.ok(rows.some((r) => r.slug === 'c-c9'))
  assert.ok(rows.some((r) => r.name === 'No Phone' && r.slug === ''))
  // an unknown decision is never shown as one
  assert.equal(mergeFounders([], [reg({ decision: 'maybe' })])[0].review.decision, null)
})

test('filters: source, review, state, track, game status, search by name, business or phone digits', () => {
  const rows = mergeFounders(
    [game(), game({ name: 'Ravi', phone: '+919800000002', businessName: 'Chai Point', state: 'Jharkhand', gameStatusKey: 'sent', track: { ...game().track!, track: 'C' }, readiness: 80 })],
    [reg(), reg({ candidateId: 'c2', name: 'Sita', phone: '9800000003', decision: 'needs_info' })],
  )
  assert.deepEqual(filterFounders(rows, { source: 'game' }).map((r) => r.name), ['Ravi'])
  assert.deepEqual(filterFounders(rows, { review: 'needs_info' }).map((r) => r.name), ['Sita'])
  assert.equal(filterFounders(rows, { review: 'unreviewed' }).length, 2)
  assert.equal(filterFounders(rows, { review: 'reviewed' }).length, 1)
  assert.deepEqual(filterFounders(rows, { state: 'jharkhand' }).map((r) => r.name), ['Ravi'])
  assert.deepEqual(filterFounders(rows, { track: 'C' }).map((r) => r.name), ['Ravi'])
  assert.deepEqual(filterFounders(rows, { game: 'sent' }).map((r) => r.name), ['Ravi'])
  assert.deepEqual(filterFounders(rows, { q: 'chai' }).map((r) => r.name), ['Ravi'])
  assert.deepEqual(filterFounders(rows, { q: '00003' }).map((r) => r.name), ['Sita'])
  assert.deepEqual(filterFounders(rows, { sort: 'readiness' })[0].name, 'Ravi')
  assert.deepEqual(filterFounders(rows, { sort: 'name' }).map((r) => r.name), ['Asha', 'Ravi', 'Sita'])
})

test('filters from the address bar: unknown values are dropped', () => {
  assert.deepEqual(parseFounderFilters({ source: 'game', review: 'nope', track: 'B', q: '  asha ', sort: 'x', game: ['sent', 'closed'] }), {
    q: 'asha', source: 'game', review: undefined, state: undefined, track: 'B', game: 'sent', sort: undefined, view: undefined,
  })
  assert.equal(parseFounderFilters({ view: 'team' }).view, 'team')
  assert.equal(parseFounderFilters({ view: 'other' }).view, undefined)
})

test('CSV: byte-order mark, CRLF, every row the header\'s width, Indian time, no formulas', () => {
  const rows = mergeFounders([game({ name: '=HYPERLINK("x")' , phone: '+919800000009' })], [reg({ decision: 'hold', reviewedBy: 'Meera', reviewedAt: '2026-12-20T00:00:00.000Z' })])
  const csv = foundersToCsv(rows)
  assert.ok(csv.startsWith('\uFEFF"Source"'))
  assert.ok(csv.endsWith('\r\n'))
  const lines = csv.slice(1).trimEnd().split('\r\n')
  assert.equal(lines.length, 3)
  for (const l of lines) assert.equal(l.split('","').length, FOUNDERS_CSV_HEADER.length)
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`))
  assert.ok(csv.includes('"Hold","Meera","2026-12-20 05:30"'))
  assert.ok(csv.includes('"Game only"'))
  assert.equal(istTime('2026-12-01T20:00:00Z'), '2026-12-02 01:30')
  assert.equal(istTime(null), '')
  assert.equal(csvCell('+919800000001'), '"+919800000001"')
  assert.equal(csvCell('-x'), `"'-x"`)
})

test('team CSV: the eight things the team asked for, blank where a registration has no game', () => {
  const rows = mergeFounders([game(), game({ name: 'Ravi', phone: '+919800000002', phasesDone: null, phasesTotal: null })], [reg({ candidateId: 'c2', name: 'Sita', phone: '9800000003' })])
  const csv = teamCsv(filterFounders(rows, { sort: 'name' }))
  assert.ok(csv.startsWith('\uFEFF"Name","Number","Email","Business name","Type of business","Signed up (IST)","Stages completed","District","State"\r\n'))
  const lines = csv.slice(1).trimEnd().split('\r\n')
  assert.equal(lines.length, 4)
  for (const l of lines) assert.equal(l.split('","').length, TEAM_CSV_HEADER.length)
  assert.equal(lines[1], '"Asha Devi","+919800000001","","Kheti","Sells to people (B2C)","2026-12-05 14:30","3 of 8","Patna","Bihar"')
  assert.ok(lines[2].startsWith('"Ravi","+919800000002",'))
  assert.ok(lines[2].includes('"Sells to people (B2C)","2026-12-05 14:30","","Patna"'))
  assert.equal(lines[3], '"Sita","+919800000003","asha@example.in","","","2026-11-01 14:30","","Gaya","Bihar"')
})

console.log(`\n${passed} passed`)
