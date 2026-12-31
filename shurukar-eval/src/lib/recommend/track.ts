/**
 * Track recommendation, as specified in "ShuruKar and UniVenIQ: evaluation,
 * track recommendation and resource recommendation" (1 Dec 2026, commit 1d5190b).
 *
 * Three engines read the saved evidence and each suggest a stage; the
 * recommender takes the most cautious confident answer and applies at most one
 * demotion. Nothing here assigns a track: a reviewer does.
 *
 *   Track A = Shuruaat (idea)  ·  Track B = Udaan (built, up to a few paying customers)
 *   Track C = Vistaar (steady business with proof)
 *
 * Engines on the SURU eval app, in the ShuruKar edition's order:
 *   self-assessment  — from the registration answers (declared stage, paying customers, team)
 *   suru-laya        — the latest SURU assessment (the routed question set, when scored)
 *   runway36         — the founder's Runway 36 game result, when one is linked (40%, never sets the track)
 *
 * Kept free of Prisma and Next so it can be tested with plain tsx.
 */

export type Track = 'A' | 'B' | 'C'

export const TRACK_INFO: Record<Track, { name: string; stage: string; forWhom: string }> = {
  A: { name: 'Shuruaat', stage: 'Idea', forWhom: 'Wants to start; idea or proof of concept, no built solution yet' },
  B: { name: 'Udaan', stage: 'MVP', forWhom: 'Built a solution; from no customer conversations up to a few paying customers' },
  C: { name: 'Vistaar', stage: 'Scale', forWhom: 'Steady business with paying customers, revenue proof and a team' },
}

export const trackLabel = (t: Track | null) => (t ? `Track ${t} · ${TRACK_INFO[t].name}` : 'No recommendation')

/** packages/engines-open/config/recommender.json */
export const RECOMMENDER_CONFIG = {
  minConfidence: 0.5,
  borderlineBelow: 0.6,
  trackC: { minPayingCustomers: 3, requireRevenueProof: true, minPeopleBesidesFounder: 2 },
}

export type Dimension = 'paying_customers' | 'revenue_proof' | 'people_besides_founder'

export interface EngineResult {
  engine: 'self-assessment' | 'suru-laya' | 'runway36'
  ran: boolean
  stageSignal: Track | null
  confidence: number
  needsHuman: boolean
  dimensions: Partial<Record<Dimension, number>>
  explanation: string[]
}

export interface Recommendation {
  track: Track | null
  confidence: number
  needsHuman: boolean
  reasons: string[]
  conflicts: string[]
}

const ORDER: Record<Track, number> = { A: 0, B: 1, C: 2 }
const LOWER: Record<Track, Track> = { A: 'A', B: 'A', C: 'B' }
const round2 = (n: number) => Math.round(n * 100) / 100
const pct = (n: number) => `${Math.round(n * 100)}%`
const lowest = (ts: Track[]): Track => ts.reduce((a, b) => (ORDER[b] < ORDER[a] ? b : a))

// ---------------------------------------------------------------- engines

/** Registration answers, as the form stores them (English option labels). */
export interface RegistrationFacts {
  declaredStage: string // idea | built | in_market | other
  payingCustomers: string | null // "None yet" | "1–5" | "6–20" | "More than 20"
  teamSize: string | null // "Alone" | "2–3 people" | "4 or more"
}

/**
 * The bucket's lower bound: a founder moves up only by showing evidence, so
 * "1–5" counts as 1, not 3. Unknown is null.
 */
export function payingCount(bucket: string | null): number | null {
  const s = (bucket ?? '').trim().toLowerCase().replace(/[–—]/g, '-')
  if (!s) return null
  if (/^none|nobody|^0$/.test(s)) return 0
  if (/more than\s*(\d+)/.test(s)) return Number(s.match(/more than\s*(\d+)/)![1]) + 1
  const m = s.match(/^(\d+)/)
  return m ? Number(m[1]) : null
}

/** People besides the founder, from the team answer's lower bound. */
export function peopleBesidesFounder(team: string | null): number | null {
  const s = (team ?? '').trim().toLowerCase().replace(/[–—]/g, '-')
  if (!s) return null
  if (/alone|just me|only me/.test(s)) return 0
  const m = s.match(/(\d+)/)
  return m ? Math.max(0, Number(m[1]) - 1) : null
}

const STAGE_TO_TRACK: Record<string, Track> = { idea: 'A', built: 'B', in_market: 'C' }

/**
 * Evaluation 2, self-assessment: reads what the founder declared, calls no
 * model, starts at 80% and loses points for each gap. Never moves anyone up.
 * The registration has no readiness frameworks, so that −0.15 rule never fires,
 * and no revenue-proof upload, so revenue_proof is 0.
 */
export function selfAssessmentEngine(f: RegistrationFacts): EngineResult {
  const base = { engine: 'self-assessment' as const, ran: true }
  const signal0 = STAGE_TO_TRACK[f.declaredStage]
  const paying = payingCount(f.payingCustomers)
  const people = peopleBesidesFounder(f.teamSize)
  const dimensions: EngineResult['dimensions'] = { revenue_proof: 0 }
  if (paying !== null) dimensions.paying_customers = paying
  if (people !== null) dimensions.people_besides_founder = people

  if (!signal0) {
    return {
      ...base, stageSignal: null, confidence: 0, needsHuman: true, dimensions,
      explanation: ['No declared stage: the founder did not answer where they are (often an unfinished form).'],
    }
  }
  let signal: Track = signal0
  let conf = 0.8
  const explanation = [`Declared ${f.declaredStage.replace('_', ' ')} → Track ${signal0}.`]
  if (paying === null) {
    conf -= 0.2
    explanation.push('Paying customers not given (−0.20).')
  }
  if (signal === 'C' && paying === 0) {
    signal = 'B'
    conf -= 0.2
    explanation.push('In market but no paying customers: signal lowered to B (−0.20).')
  }
  if (signal0 === 'A' && paying !== null && paying > 0) {
    conf -= 0.1
    explanation.push('Declared idea but reports paying customers (−0.10, reviewer should check).')
  }
  conf = round2(Math.min(0.95, Math.max(0.1, conf)))
  return { ...base, stageSignal: signal, confidence: conf, needsHuman: false, dimensions, explanation }
}

export interface AssessmentFacts {
  band: string
  scenario: string | null
  confidence: number | null
  needsHuman: boolean
}

/**
 * Evaluation 3, suru-laya: the latest SURU assessment. Its stage is the
 * question set it was routed to; unscored means a decisive answer was missing
 * or doubtful, so it gives no stage and asks for a person.
 */
export function suruLayaEngine(a: AssessmentFacts | null): EngineResult {
  const base = { engine: 'suru-laya' as const, dimensions: {} }
  if (!a) {
    return { ...base, ran: false, stageSignal: null, confidence: 0, needsHuman: false, explanation: ['Not run: no SURU assessment yet.'] }
  }
  const conf = round2(a.confidence ?? 0)
  if (a.band === 'unscored' || !a.scenario || !(a.scenario in ORDER)) {
    return {
      ...base, ran: true, stageSignal: null, confidence: conf, needsHuman: true,
      explanation: ['Unscored: a decisive answer was missing or uncertain, so a person decides. Missing evidence is not bad evidence.'],
    }
  }
  return {
    ...base, ran: true, stageSignal: a.scenario as Track, confidence: conf, needsHuman: a.needsHuman,
    explanation: [`Scored on question set ${a.scenario}, band ${a.band}, ${pct(conf)} confidence.`],
  }
}

export interface GameFacts {
  stage: string // idea | mvp | growth
  readiness?: number | null
  playedAt?: string | null
}

export const RUNWAY36_STAGE_CONFIDENCE = 0.4
const GAME_STAGE: Record<string, Track> = { idea: 'A', mvp: 'B', growth: 'C' }

/**
 * Evaluation 4, runway36: the stage the player chose in the game, at a fixed
 * 40% — below the 50% bar, so it can flag a disagreement but never set the track.
 */
export function runway36Engine(g: GameFacts | null): EngineResult {
  const base = { engine: 'runway36' as const, needsHuman: false, dimensions: {} }
  if (!g) return { ...base, ran: false, stageSignal: null, confidence: 0, explanation: ['No game played.'] }
  const t = GAME_STAGE[(g.stage ?? '').toLowerCase()]
  if (!t) return { ...base, ran: true, stageSignal: null, confidence: 0, explanation: [`Game stage "${g.stage}" gives no signal.`] }
  const r = g.readiness != null ? `, readiness ${g.readiness}` : ''
  return {
    ...base, ran: true, stageSignal: t, confidence: RUNWAY36_STAGE_CONFIDENCE,
    explanation: [`Played at the ${g.stage} stage${r}. A game stage counts at 40%, so it can flag but not set the track.`],
  }
}

// ---------------------------------------------------------------- recommender

/** recommendTrack: the lowest confident stage, then at most one demotion. Assigns nothing. */
export function recommendTrack(results: EngineResult[], cfg = RECOMMENDER_CONFIG): Recommendation {
  const reasons: string[] = []
  const conflicts: string[] = []
  const signalled = results.filter((r): r is EngineResult & { stageSignal: Track } => r.stageSignal !== null)
  const confident = signalled.filter((r) => r.confidence >= cfg.minConfidence)

  let needsHuman = false
  for (const r of results) {
    if (r.needsHuman) {
      needsHuman = true
      conflicts.push(`${r.engine} asked for a person.`)
    }
  }

  let track: Track | null
  let confidence: number
  // 1. Lowest confident stage.
  if (confident.length > 0) {
    track = lowest(confident.map((r) => r.stageSignal))
    const givers = confident.filter((r) => r.stageSignal === track)
    confidence = Math.min(...givers.map((r) => r.confidence))
    reasons.push(`Lowest confident stage is Track ${track} (${givers.map((g) => `${g.engine} ${pct(g.confidence)}`).join(', ')}).`)
    // 2. Confident engines that differ.
    const stages = new Set(confident.map((r) => r.stageSignal))
    if (stages.size > 1) {
      needsHuman = true
      conflicts.push(`Confident engines disagree: ${confident.map((r) => `${r.engine} says ${r.stageSignal}`).join(', ')}.`)
    }
  } else {
    needsHuman = true
    if (signalled.length > 0) {
      track = lowest(signalled.map((r) => r.stageSignal))
      confidence = Math.min(...signalled.filter((r) => r.stageSignal === track).map((r) => r.confidence))
      conflicts.push(`No engine is confident (50% or more); Track ${track} is shown only as a starting point.`)
    } else {
      track = null
      confidence = 0
      conflicts.push('No engine suggested a stage.')
    }
  }

  // 3. Track C needs evidence; an unknown fact counts as 0.
  let demoted = false
  if (track === 'C') {
    const fact = (d: Dimension) => results.find((r) => r.dimensions[d] !== undefined)?.dimensions[d] ?? 0
    const paying = fact('paying_customers')
    const proof = fact('revenue_proof')
    const people = fact('people_besides_founder')
    const missing: string[] = []
    if (paying < cfg.trackC.minPayingCustomers) missing.push(`${cfg.trackC.minPayingCustomers}+ paying customers (has ${paying})`)
    if (cfg.trackC.requireRevenueProof && proof < 1) missing.push('revenue proof attached')
    if (people < cfg.trackC.minPeopleBesidesFounder) missing.push(`${cfg.trackC.minPeopleBesidesFounder}+ people besides the founder (has ${people})`)
    if (missing.length > 0) {
      track = 'B'
      demoted = true
      reasons.push(`Track C needs ${missing.join(', ')}; recommended B.`)
    }
  }

  // 4. Borderline leans lower.
  if (!demoted && confident.length > 0 && (track === 'B' || track === 'C') && confidence < cfg.borderlineBelow) {
    const from = track
    track = LOWER[track]
    reasons.push(`Borderline: ${pct(confidence)} is under ${pct(cfg.borderlineBelow)}, so one track lower (${from} → ${track}).`)
  }

  // 5. Anything below asks for a person.
  if (track) {
    const below = results.filter((r) => r.stageSignal && ORDER[r.stageSignal] < ORDER[track!])
    if (below.length > 0) {
      needsHuman = true
      conflicts.push(`${below.map((r) => `${r.engine} suggests ${r.stageSignal}`).join(', ')}, below Track ${track}.`)
    }
  }

  return { track, confidence: round2(confidence), needsHuman, reasons, conflicts }
}

// ---------------------------------------------------------------- Udaan entry lane

export interface LaneFacts {
  payingCustomers: string | null
  customersSpokenTo: string | null
  usersCount: string | null
  willingnessToPay: string | null
}

/**
 * A suggested Udaan entry lane (Udaan course overview). The real lane is set by
 * the proof-of-work diagnosis; this reads only what the registration says.
 *   1 — built, no customer conversations on record      → starts at Module 1
 *   2 — conversations or interest, no payment            → starts at Module 2
 *   3 — one or a few paying customers                    → starts at Module 3
 */
export function suggestUdaanLane(f: LaneFacts): 1 | 2 | 3 {
  const paying = payingCount(f.payingCustomers)
  if (paying !== null && paying > 0) return 3
  if (/someone already has/i.test(f.willingnessToPay ?? '')) return 3
  const talked = payingCount(f.customersSpokenTo)
  const users = payingCount(f.usersCount)
  const interest = /would pay|say they would/i.test(f.willingnessToPay ?? '')
  if ((talked !== null && talked > 0) || (users !== null && users > 0) || interest) return 2
  return 1
}

// ---------------------------------------------------------------- one candidate

export interface CandidateFacts {
  declaredStage: string
  answers: Record<string, string | undefined>
  assessment: AssessmentFacts | null
  game?: GameFacts | null
}

export interface CandidateRecommendation extends Recommendation {
  engines: EngineResult[]
  udaanLane: 1 | 2 | 3 | null
  notes: string[]
}

export function recommendForCandidate(c: CandidateFacts): CandidateRecommendation {
  const a = c.answers
  // Intake stores "idea" when the stage question was never answered, so Laya has
  // a question set to use. Only a stage the founder actually chose counts here.
  const answered = (a.declared_stage ?? '').trim() !== ''
  const declaredStage = answered ? c.declaredStage : 'not_answered'
  const engines = [
    selfAssessmentEngine({ declaredStage, payingCustomers: a.paying_customers ?? null, teamSize: a.team_size ?? null }),
    suruLayaEngine(c.assessment),
    runway36Engine(c.game ?? null),
  ]
  const rec = recommendTrack(engines)
  const notes: string[] = []
  const paying = payingCount(a.paying_customers ?? null)
  if (rec.track === 'B' && declaredStage === 'in_market' && paying !== null && paying > 20) {
    notes.push('Reports more than 20 paying customers: consider Vistaar once revenue proof and the team are seen.')
  }
  const udaanLane =
    rec.track === 'B'
      ? suggestUdaanLane({
          payingCustomers: a.paying_customers ?? null,
          customersSpokenTo: a.customers_spoken_to ?? null,
          usersCount: a.users_count ?? null,
          willingnessToPay: a.willingness_to_pay ?? null,
        })
      : null
  return { ...rec, engines, udaanLane, notes }
}

/** The answer fields the recommender reads; the list query loads only these. */
export const RECOMMENDER_FIELDS = ['name', 'declared_stage', 'paying_customers', 'team_size', 'customers_spoken_to', 'users_count', 'willingness_to_pay'] as const

/** One engine's outcome in a few words, for tables and CSV. */
export function engineSummary(r: EngineResult): string {
  if (!r.ran) return 'not run'
  if (!r.stageSignal) return r.needsHuman ? 'no signal, needs a person' : 'no signal'
  return `${r.stageSignal} ${pct(r.confidence)}${r.needsHuman ? ', needs a person' : ''}`
}
