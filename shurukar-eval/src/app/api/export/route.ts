import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import {
  CANDIDATE_INCLUDE,
  buildCandidateWhere,
  buildOrderBy,
  isAssessmentSort,
  matchesTrack,
  parseFilters,
  recommendationFor,
  sortRows,
  toCsv,
  toTrackCsv,
  type CandidateRow,
} from '@/lib/query'

/** Hard ceiling, so one export cannot pull the whole table into memory. */
const MAX_ROWS = 20_000

/**
 * CSV of the current filtered set.
 *
 * It parses the same URL with the same `parseFilters` and builds the same
 * `where` as the list screen, so the export and the view it was taken from can
 * never disagree about which candidates are in scope.
 *
 *   /api/export?<filters>             every column, including the track recommendation
 *   /api/export?<filters>&view=tracks the track recommendations only, grouped by track
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const filters = parseFilters(Object.fromEntries(searchParams.entries()))
  const where = buildCandidateWhere(filters)

  const fetched = (await prisma.candidate.findMany({
    where,
    include: CANDIDATE_INCLUDE,
    orderBy: buildOrderBy(filters.sort),
    take: MAX_ROWS,
  })) as CandidateRow[]
  const rows = fetched.filter((r) => matchesTrack(recommendationFor(r), filters.track))

  const ordered = isAssessmentSort(filters.sort) ? sortRows(rows, filters.sort) : rows
  const stamp = new Date().toISOString().slice(0, 10)
  const tracks = searchParams.get('view') === 'tracks'
  const scope = filters.state ? `-${filters.state.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : ''

  return new NextResponse(tracks ? toTrackCsv(ordered) : toCsv(ordered), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="shurukar-${tracks ? 'track-recommendations' : 'candidates'}${scope}-${stamp}.csv"`,
    },
  })
}
