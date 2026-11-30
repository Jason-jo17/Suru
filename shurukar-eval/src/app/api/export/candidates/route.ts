import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import {
  EXPORT_PAGE,
  WindowLimiter,
  checkExportKey,
  exportCandidate,
  nextCursor,
  parseSince,
  type CandidateForExport,
} from '@/lib/export/candidates'

export const dynamic = 'force-dynamic'

/** 30 requests a minute per address, and 10 wrong keys in 15 minutes locks that address out. */
const requests = new WindowLimiter(30, 60_000)
const wrongKeys = new WindowLimiter(10, 15 * 60_000)

const clientOf = (req: Request) =>
  req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown'

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/**
 * Registrations and their latest assessment for the ShuruKar platform's
 * prefill. Read-only, behind x-export-key (EXPORT_API_KEY); the reviewer
 * sign-in does not apply here (see middleware.ts). See src/lib/export/candidates.ts.
 */
export async function GET(req: Request) {
  const who = clientOf(req)
  if (!requests.allow(who)) return json({ error: 'Too many export requests. Try again in a minute.' }, 429)
  const check = checkExportKey(req.headers.get('x-export-key'), process.env.EXPORT_API_KEY)
  if (check === 'not_configured') return json({ error: 'Export is not set up on this server' }, 503)
  if (check === 'wrong') {
    if (!wrongKeys.allow(who)) return json({ error: 'Too many wrong keys. Wait 15 minutes and try again.' }, 429)
    return json({ error: 'Export key missing or wrong' }, 401)
  }
  const since = parseSince(new URL(req.url).searchParams.get('since'))
  if (!since) return json({ error: 'since must be an ISO date' }, 400)

  const rows = await prisma.candidate.findMany({
    // New registrations, and older ones whose latest assessment is newer than `since` (a re-score).
    where: { OR: [{ createdAt: { gt: since } }, { assessments: { some: { isLatest: true, createdAt: { gt: since } } } }] },
    orderBy: { createdAt: 'asc' },
    take: EXPORT_PAGE,
    select: {
      id: true,
      externalId: true,
      state: true,
      district: true,
      block: true,
      persona: true,
      declaredStage: true,
      createdAt: true,
      responses: { select: { fieldId: true, value: true } },
      assessments: {
        where: { isLatest: true },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          id: true, band: true, founderProblem: true, problemSolution: true, solutionMarket: true, scenario: true,
          needsHuman: true, confidence: true, flags: true, explanation: true, createdAt: true, layaRunId: true,
        },
      },
    },
  })
  const runIds = rows.flatMap((c) => c.assessments.map((a) => a.layaRunId)).filter((x): x is string => !!x)
  const runs = runIds.length
    ? await prisma.layaRun.findMany({ where: { id: { in: runIds } }, select: { id: true, answers: true } })
    : []
  const answersByRun = new Map(runs.map((r) => [r.id, r.answers]))
  const full: CandidateForExport[] = rows.map((c) => ({
    ...c,
    layaAnswers: c.assessments[0]?.layaRunId ? answersByRun.get(c.assessments[0].layaRunId) ?? null : null,
  }))
  const more = rows.length === EXPORT_PAGE
  // A full page continues from the last registration's time; otherwise from the newest change seen.
  const next = more ? full[full.length - 1].createdAt.toISOString() : nextCursor(full)
  return json({ candidates: full.map(exportCandidate), more, next })
}
