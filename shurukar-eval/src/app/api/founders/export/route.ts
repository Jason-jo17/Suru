import { NextResponse, type NextRequest } from 'next/server'
import { loadFounders } from '@/lib/founders/load'
import { filterFounders, parseFounderFilters } from '@/lib/founders/merge'
import { foundersToCsv } from '@/lib/founders/csv'

export const dynamic = 'force-dynamic'

/** The founders view as a CSV, with the filters on screen. Signed-in reviewers only (middleware). */
export async function GET(request: NextRequest) {
  const filters = parseFounderFilters(Object.fromEntries(request.nextUrl.searchParams))
  const { founders } = await loadFounders()
  const csv = foundersToCsv(filterFounders(founders, filters))
  const day = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="shurukar-all-founders-${day}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
}
