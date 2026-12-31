/**
 * Reads founders from the Runway 36 game, server to server.
 *
 * The game keeps its own database on its own server; nothing is copied here.
 * Every page load asks the game afresh, with the game's reviewer code, so the
 * team always sees who has joined and how far they got.
 *
 * Configured by environment (server-side only, never sent to a browser):
 *   GAME_API_URL        the game's address, e.g. https://runway36.inunity934.tech
 *   GAME_REVIEWER_KEY   the game's REVIEWER_KEY
 *
 * With either unset, the founders view still shows every registration and says
 * the game is not connected.
 */

export interface GameTrack {
  track: 'A' | 'B' | 'C'
  programme: string
  lane: number | null
  confidence: number
  needsHuman: boolean
  startModule: string
}

/** One founder as the game's /reviewer/founders.json lists them (server/founders-csv.ts in the game). */
export interface GameFounder {
  name: string
  phone: string | null
  phoneVerified: boolean
  email: string
  businessName: string
  businessType: string
  sector: string
  stage: string
  signedUpAt: string
  lastActiveAt: string | null
  phasesDone: number | null
  phasesTotal: number | null
  gameStatus: string
  gameStatusKey: 'sent' | 'finished' | 'closed' | 'playing' | 'none'
  gamesPlayed: number
  state: string
  district: string
  runId: string | null
  readiness: number | null
  track: GameTrack | null
}

/** One game as the game's reviewer sees it: only what the founder agreed to share. */
export interface GameRun {
  id: string
  venture: string
  stage: string
  sector: string
  place: string
  submittedAt: string | null
  completed: boolean
  readiness: number
  months: number
  status?: { key: string; label: string }
  answers: Array<{ question: string; answer: string; note?: string }>
  writing: Array<{ question: string; level: number; feedback?: string }>
  /** the game's written read for reviewers, when it has one */
  insights?: { reviewer?: { market?: string; pressure?: string; interviewQuestions?: string[] } } | null
}

export type GameResult<T> = { ok: true; data: T } | { ok: false; reason: string }

const TIMEOUT_MS = 10_000

function config(): { base: string; key: string } | null {
  const base = process.env.GAME_API_URL?.trim().replace(/\/+$/, '')
  const key = process.env.GAME_REVIEWER_KEY?.trim()
  if (!base || !key) return null
  return { base, key }
}

export const gameConfigured = () => config() !== null

async function getJson<T>(path: string): Promise<GameResult<T>> {
  const c = config()
  if (!c) return { ok: false, reason: 'The game is not connected yet (GAME_API_URL and GAME_REVIEWER_KEY are not set).' }
  try {
    const res = await fetch(`${c.base}/api/runway36${path}`, {
      headers: { 'x-reviewer-key': c.key, accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (res.status === 401) return { ok: false, reason: 'The game refused the reviewer code. Check GAME_REVIEWER_KEY.' }
    if (res.status === 429) return { ok: false, reason: 'The game is locking out wrong codes for 15 minutes. Check GAME_REVIEWER_KEY, then try again.' }
    if (res.status === 404) return { ok: false, reason: 'The game does not have the founders list yet. It needs the latest game release.' }
    if (!res.ok) return { ok: false, reason: `The game answered ${res.status}. Try again in a minute.` }
    return { ok: true, data: (await res.json()) as T }
  } catch (err) {
    const timedOut = (err as Error).name === 'TimeoutError'
    return { ok: false, reason: timedOut ? 'The game took too long to answer. Try again in a minute.' : 'The game could not be reached. Try again in a minute.' }
  }
}

/** Every founder who joined the game, one per phone number, newest first. */
export async function fetchGameFounders(): Promise<GameResult<{ generatedAt: string; founders: GameFounder[] }>> {
  return getJson('/reviewer/founders.json')
}

/** One founder's games, by phone number (E.164). */
export async function fetchGameRuns(phone: string): Promise<GameResult<GameRun[]>> {
  const r = await getJson<{ runs: GameRun[] }>(`/reviewer/runs?phone=${encodeURIComponent(phone)}`)
  return r.ok ? { ok: true, data: r.data.runs } : r
}
