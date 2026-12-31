import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import {
  WindowLimiter,
  checkExportKey,
  decodeCursor,
  encodeCursor,
  exportCandidate,
  parseLimit,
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
 * Consented registrations, their latest assessment and the reviewer's decision,
 * for the ShuruKar platform. Read-only, behind x-export-key (EXPORT_API_KEY);
 * the reviewer sign-in does not apply here (see middleware.ts).
 *
 *   ?since=<iso>   records changed after that time (default: all)
 *   ?cursor=<next> the next page; takes the place of since
 *   ?limit=<n>     1-500, default 500
 *
 * Returns { candidates, next, nextSince }. Follow `next` until it is null, then
 * keep `nextSince` as the `since` of the next run.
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

  const params = new URL(req.url).searchParams
  const limit = parseLimit(params.get('limit'))
  if (limit === null) return json({ error: `limit must be a whole number from 1 to 500` }, 400)
  const rawCursor = params.get('cursor')
  const cursor = rawCursor ? decodeCursor(rawCursor) : null
  if (rawCursor && !cursor) return json({ error: 'cursor is not one this export gave out' }, 400)
  const since = cursor ? null : parseSince(params.get('since'))
  if (!cursor && !since) return json({ error: 'since must be an ISO 8601 date' }, 400)

  const changed = cursor
    ? { OR: [{ updatedAt: { gt: cursor.at } }, { updatedAt: cursor.at, id: { gt: cursor.id } }] }
    : { updatedAt: { gt: since! } }

  const rows = await prisma.candidate.findMany({
    where: { consentAt: { not: null }, ...changed },
    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    take: limit + 1,
    select: {
      id: true,
      externalId: true,
      state: true,
      district: true,
      block: true,
      persona: true,
      declaredStage: true,
      language: true,
      consentAt: true,
      updatedAt: true,
      contact: { select: { phone: true, email: true, phoneVerifiedAt: true, emailVerifiedAt: true } },
      responses: { select: { fieldId: true, value: true } },
      assessments: {
        where: { isLatest: true },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          band: true, scenario: true, needsHuman: true, flags: true, explanation: true, createdAt: true,
          layaRunId: true, distillerVersion: true, questionSetVersion: true, reviewerDecision: true, reviewedAt: true,
        },
      },
    },
  })
  const more = rows.length > limit
  const page = more ? rows.slice(0, limit) : rows

  const runIds = page.flatMap((c) => c.assessments.map((a) => a.layaRunId)).filter((x): x is string => !!x)
  const runs = runIds.length
    ? await prisma.layaRun.findMany({ where: { id: { in: runIds } }, select: { id: true, answers: true } })
    : []
  const answersByRun = new Map(runs.map((r) => [r.id, r.answers]))
  const full: CandidateForExport[] = page.map((c) => ({
    ...c,
    layaAnswers: c.assessments[0]?.layaRunId ? answersByRun.get(c.assessments[0].layaRunId) ?? null : null,
  }))

  const last = page[page.length - 1]
  return json({
    candidates: full.map(exportCandidate),
    next: more ? encodeCursor({ at: last.updatedAt, id: last.id }) : null,
    // Safe to store as the next run's `since` once `next` is null: every record up to it has been sent.
    nextSince: last ? last.updatedAt.toISOString() : cursor ? cursor.at.toISOString() : since!.toISOString(),
  })
}
