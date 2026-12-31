/**
 * Track recommendation, checked against the specification's own worked examples.
 * Run: npx tsx test/trackRecommendation.test.ts
 */
import assert from 'node:assert/strict'
import {
  payingCount,
  peopleBesidesFounder,
  recommendForCandidate,
  recommendTrack,
  runway36Engine,
  selfAssessmentEngine,
  suggestUdaanLane,
  suruLayaEngine,
  type EngineResult,
} from '../src/lib/recommend/track'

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

const eng = (engine: EngineResult['engine'], stageSignal: 'A' | 'B' | 'C' | null, confidence: number, extra: Partial<EngineResult> = {}): EngineResult => ({
  engine, ran: true, stageSignal, confidence, needsHuman: false, dimensions: {}, explanation: [], ...extra,
})
const notRun = (engine: EngineResult['engine']) => eng(engine, null, 0, { ran: false })

console.log('\nWorked examples (spec page 10)\n')
test('SA B 0.65, laya not run, runway36 C 0.40 → B, 65%, no flag', () => {
  const r = recommendTrack([eng('self-assessment', 'B', 0.65), notRun('suru-laya'), eng('runway36', 'C', 0.4)])
  assert.deepEqual([r.track, r.confidence, r.needsHuman], ['B', 0.65, false])
})
test('SA C 0.80, laya C 0.70, 5 paying, no revenue proof → B, 70%, no flag', () => {
  const r = recommendTrack([
    eng('self-assessment', 'C', 0.8, { dimensions: { paying_customers: 5, revenue_proof: 0, people_besides_founder: 3 } }),
    eng('suru-laya', 'C', 0.7),
  ])
  assert.deepEqual([r.track, r.confidence, r.needsHuman], ['B', 0.7, false])
})
test('SA B 0.55, laya A 0.72 → A, 72%, human review', () => {
  const r = recommendTrack([eng('self-assessment', 'B', 0.55), eng('suru-laya', 'A', 0.72)])
  assert.deepEqual([r.track, r.confidence, r.needsHuman], ['A', 0.72, true])
})
test('SA B 0.55 only → borderline → A, 55%, no flag', () => {
  const r = recommendTrack([eng('self-assessment', 'B', 0.55)])
  assert.deepEqual([r.track, r.confidence, r.needsHuman], ['A', 0.55, false])
})
test('laya unscored (needs a person), SA B 0.80 → B, 80%, human review', () => {
  const r = recommendTrack([eng('self-assessment', 'B', 0.8), eng('suru-laya', null, 0.4, { needsHuman: true })])
  assert.deepEqual([r.track, r.confidence, r.needsHuman], ['B', 0.8, true])
})

console.log('\nRecommender rules\n')
test('no confident engine: lowest suggestion as a starting point, needs a person', () => {
  const r = recommendTrack([eng('self-assessment', 'B', 0.4), eng('runway36', 'A', 0.4)])
  assert.deepEqual([r.track, r.confidence, r.needsHuman], ['A', 0.4, true])
})
test('no signal at all: no track', () => {
  const r = recommendTrack([eng('self-assessment', null, 0, { needsHuman: true }), notRun('suru-laya'), notRun('runway36')])
  assert.equal(r.track, null)
  assert.equal(r.needsHuman, true)
})
test('Track C stays C only with 3+ paying, revenue proof and 2+ people', () => {
  const ok = recommendTrack([eng('self-assessment', 'C', 0.8, { dimensions: { paying_customers: 3, revenue_proof: 1, people_besides_founder: 2 } })])
  assert.equal(ok.track, 'C')
  const unknown = recommendTrack([eng('self-assessment', 'C', 0.8)])
  assert.equal(unknown.track, 'B') // an unknown fact counts as 0
})
test('a game stage below the track asks for a person but does not move it', () => {
  const r = recommendTrack([eng('self-assessment', 'B', 0.8), eng('runway36', 'A', 0.4)])
  assert.deepEqual([r.track, r.needsHuman], ['B', true])
})
test('only one demotion: a demoted C does not also lean lower', () => {
  const r = recommendTrack([eng('self-assessment', 'C', 0.55)])
  assert.equal(r.track, 'B')
})

console.log('\nEngines\n')
test('self-assessment: built, no paying answer → B at 60%', () => {
  const r = selfAssessmentEngine({ declaredStage: 'built', payingCustomers: null, teamSize: 'Alone' })
  assert.deepEqual([r.stageSignal, r.confidence, r.needsHuman], ['B', 0.6, false])
  assert.deepEqual(r.dimensions, { revenue_proof: 0, people_besides_founder: 0 })
})
test('self-assessment: in market with no paying customers → B at 60%', () => {
  const r = selfAssessmentEngine({ declaredStage: 'in_market', payingCustomers: 'None yet', teamSize: '2–3 people' })
  assert.deepEqual([r.stageSignal, r.confidence], ['B', 0.6])
})
test('self-assessment: in market with paying customers → C at 80%', () => {
  const r = selfAssessmentEngine({ declaredStage: 'in_market', payingCustomers: '6–20', teamSize: '4 or more' })
  assert.deepEqual([r.stageSignal, r.confidence, r.dimensions.paying_customers, r.dimensions.people_besides_founder], ['C', 0.8, 6, 3])
})
test('self-assessment: no declared stage → no signal, needs a person', () => {
  const r = selfAssessmentEngine({ declaredStage: 'other', payingCustomers: null, teamSize: null })
  assert.deepEqual([r.stageSignal, r.confidence, r.needsHuman], [null, 0, true])
})
test('suru-laya: scored gives its question set; unscored gives no stage and a person', () => {
  assert.equal(suruLayaEngine({ band: 'strong', scenario: 'B', confidence: 0.71, needsHuman: false }).stageSignal, 'B')
  const u = suruLayaEngine({ band: 'unscored', scenario: 'A', confidence: 0.4, needsHuman: true })
  assert.deepEqual([u.stageSignal, u.needsHuman], [null, true])
  assert.equal(suruLayaEngine(null).ran, false)
})
test('runway36: game stage at 40%; no game, no signal', () => {
  assert.deepEqual([runway36Engine({ stage: 'growth' }).stageSignal, runway36Engine({ stage: 'growth' }).confidence], ['C', 0.4])
  assert.equal(runway36Engine(null).stageSignal, null)
})
test('bucket lower bounds', () => {
  assert.deepEqual(['None yet', '1–5', '6–20', 'More than 20', '', 'Nobody yet'].map(payingCount), [0, 1, 6, 21, null, 0])
  assert.deepEqual(['Alone', '2–3 people', '4 or more', ''].map(peopleBesidesFounder), [0, 1, 3, null])
})
test('Udaan lane from what the registration says', () => {
  const base = { payingCustomers: null, customersSpokenTo: null, usersCount: null, willingnessToPay: null }
  assert.equal(suggestUdaanLane(base), 1)
  assert.equal(suggestUdaanLane({ ...base, customersSpokenTo: '1–5' }), 2)
  assert.equal(suggestUdaanLane({ ...base, payingCustomers: '1–5' }), 3)
})

console.log('\nWhole candidate\n')
test('in market, 20+ paying, Laya agrees C → Udaan lane 3, with a Vistaar note', () => {
  const r = recommendForCandidate({
    declaredStage: 'in_market',
    answers: { declared_stage: 'My solution is in the market', paying_customers: 'More than 20', team_size: '4 or more' },
    assessment: { band: 'strong', scenario: 'C', confidence: 0.7, needsHuman: false },
  })
  assert.deepEqual([r.track, r.udaanLane, r.needsHuman], ['B', 3, false])
  assert.equal(r.notes.length, 1)
})
test('idea founder, Laya scored A → Shuruaat', () => {
  const r = recommendForCandidate({
    declaredStage: 'idea', answers: { declared_stage: 'I have an idea' }, assessment: { band: 'promising', scenario: 'A', confidence: 0.66, needsHuman: false },
  })
  assert.deepEqual([r.track, r.confidence, r.needsHuman, r.udaanLane], ['A', 0.6, false, null])
})
test('stage never answered (intake defaulted it to idea) → not a declared stage', () => {
  const r = recommendForCandidate({
    declaredStage: 'idea', answers: {}, assessment: { band: 'promising', scenario: 'A', confidence: 0.66, needsHuman: false },
  })
  assert.equal(r.engines[0].stageSignal, null)
  assert.deepEqual([r.track, r.confidence, r.needsHuman], ['A', 0.66, true])
})

console.log(failures === 0 ? '\nall passed\n' : `\n${failures} failed\n`)
if (failures > 0) process.exit(1)
