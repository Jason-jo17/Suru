/**
 * Loads the founders view: every registration from this database, every game
 * founder from the game, and the reviews kept here for game-only founders.
 * If the game can't be reached, the registrations still load and the reason
 * comes back so the page can say so.
 */
import { prisma } from '@/lib/db'
import { fetchGameFounders, type GameFounder } from '@/lib/game/client'
import { CANDIDATE_INCLUDE, candidateName, personaLabel, recommendationFor, stageLabel, type CandidateRow } from '@/lib/query'
import { mergeFounders, type Founder, type RegistrationFounder } from './merge'

export interface FoundersLoad {
  founders: Founder[]
  game: { ok: true; generatedAt: string; count: number } | { ok: false; reason: string }
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null)

/** A list row with its contact, and the reviewer fields the include already returns. */
export type RegistrationRow = Omit<CandidateRow, 'assessments'> & {
  contact: { phone: string | null; email: string | null } | null
  assessments: Array<CandidateRow['assessments'][number] & { reviewedBy: string | null; reviewedAt: Date | null }>
}

export function toRegistration(c: RegistrationRow): RegistrationFounder {
  const a = c.assessments[0]
  const rec = recommendationFor(c as CandidateRow)
  return {
    candidateId: c.id,
    name: candidateName(c),
    phone: c.contact?.phone ?? null,
    email: c.contact?.email ?? null,
    state: c.state,
    district: c.district,
    block: c.block,
    persona: personaLabel(c.persona),
    declaredStage: stageLabel(c.declaredStage),
    band: a?.band ?? 'unscored',
    track: rec.track,
    trackConfidence: rec.confidence,
    createdAt: c.createdAt.toISOString(),
    decision: a?.reviewerDecision ?? null,
    reviewedBy: a?.reviewedBy ?? null,
    reviewedAt: iso(a?.reviewedAt),
  }
}

export async function loadFounders(): Promise<FoundersLoad> {
  const [gameResult, candidates, reviews] = await Promise.all([
    fetchGameFounders(),
    prisma.candidate.findMany({
      include: { ...CANDIDATE_INCLUDE, contact: { select: { phone: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      take: 20_000,
    }),
    prisma.founderReview.findMany(),
  ])
  const game: GameFounder[] = gameResult.ok ? gameResult.data.founders : []
  const founders = mergeFounders(
    game,
    (candidates as unknown as RegistrationRow[]).map(toRegistration),
    reviews.map((r) => ({ phone: r.phone, decision: r.decision, note: r.note, reviewedBy: r.reviewedBy, reviewedAt: iso(r.reviewedAt) })),
  )
  return {
    founders,
    game: gameResult.ok
      ? { ok: true, generatedAt: gameResult.data.generatedAt, count: game.length }
      : { ok: false, reason: gameResult.reason },
  }
}
