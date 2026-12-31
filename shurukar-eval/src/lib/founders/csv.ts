/**
 * The founders view as a CSV for the team: UTF-8 with a byte-order mark (so
 * Excel reads Hindi names), CRLF line ends, every cell quoted, and no cell
 * that a spreadsheet would run as a formula.
 */
import type { Founder } from './merge'

const SOURCE_WORD = { both: 'Game and registration', game: 'Game only', registration: 'Registration only' } as const
const DECISION_WORD: Record<string, string> = { advance: 'Advance', hold: 'Hold', needs_info: 'Needs info' }
const TRACK_WORD: Record<string, string> = { A: 'A · Shuruaat', B: 'B · Udaan', C: 'C · Vistaar' }

export const FOUNDERS_CSV_HEADER = [
  'Source', 'Name', 'Number', 'Email', 'State', 'District',
  'Game: business name', 'Game: type of business', 'Game: sector', 'Game: stage', 'Game: signed up (IST)', 'Game: status',
  'Game: phases completed', 'Game: readiness', 'Game: track',
  'Registration: added (IST)', 'Registration: persona', 'Registration: stage', 'Registration: band', 'Registration: track',
  'Recommended track', 'Review', 'Reviewed by', 'Reviewed at (IST)',
]

/** "2026-12-05 14:32" in Indian time; blank for no date. */
export function istTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const t = Date.parse(iso)
  return Number.isNaN(t) ? '' : new Date(t + 330 * 60_000).toISOString().slice(0, 16).replace('T', ' ')
}

export function csvCell(v: unknown): string {
  let s = v == null ? '' : String(v)
  if (/^[=@\t\r]/.test(s) || /^[+-](?!\d)/.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}

export function foundersToCsv(rows: Founder[]): string {
  const lines = rows.map((f) => {
    const g = f.game
    const r = f.registration
    return [
      SOURCE_WORD[f.source], f.name, f.phone ?? '', f.email, f.state, f.district,
      g?.businessName ?? '', g?.businessType ?? '', g?.sector ?? '', g?.stage ?? '', istTime(g?.signedUpAt),
      g ? (g.gameStatusKey === 'none' ? 'No game started' : g.gameStatus) : '',
      g && g.phasesDone != null ? `${g.phasesDone} of ${g.phasesTotal}` : '', g?.readiness ?? '',
      g?.track ? TRACK_WORD[g.track.track] : '',
      istTime(r?.createdAt), r?.persona ?? '', r?.declaredStage ?? '', r?.band ?? '', r?.track ? TRACK_WORD[r.track] : '',
      f.track ? TRACK_WORD[f.track] : '', f.review.decision ? DECISION_WORD[f.review.decision] : 'Not reviewed',
      f.review.reviewedBy ?? '', istTime(f.review.reviewedAt),
    ]
  })
  return '\uFEFF' + [FOUNDERS_CSV_HEADER, ...lines].map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

/** The eight things the team asked for, in their order; place is split so a spreadsheet can filter by state. */
export const TEAM_CSV_HEADER = [
  'Name', 'Number', 'Email', 'Business name', 'Type of business', 'Signed up (IST)', 'Stages completed', 'District', 'State',
]

/** "3 of 5", or blank when they have not started a game. */
export function stagesDone(f: Founder): string {
  const g = f.game
  return g && g.phasesDone != null ? `${g.phasesDone} of ${g.phasesTotal}` : ''
}

export function teamCsv(rows: Founder[]): string {
  const lines = rows.map((f) => [
    f.name, f.phone ?? '', f.email, f.game?.businessName ?? '', f.game?.businessType ?? '',
    istTime(f.firstSeenAt), stagesDone(f), f.district, f.state,
  ])
  return '\uFEFF' + [TEAM_CSV_HEADER, ...lines].map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
