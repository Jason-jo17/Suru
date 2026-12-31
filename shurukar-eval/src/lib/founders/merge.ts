/**
 * All founders, from both sides, one row per person.
 *
 * The game (Runway 36) and the registration (scored here by Laya) are matched
 * by phone number. A founder in both is one row with both halves; a founder in
 * only one has the other half empty. Pure: no database, no network, so the
 * matching and the filters can be tested directly.
 */
import type { GameFounder } from '@/lib/game/client'
import { phoneKey, phoneSlug } from './phone'

export type Source = 'both' | 'game' | 'registration'
export type Decision = 'advance' | 'hold' | 'needs_info'

/** One registration as the founders view needs it. */
export interface RegistrationFounder {
  candidateId: string
  name: string | null
  phone: string | null
  email: string | null
  state: string
  district: string
  block: string
  persona: string
  declaredStage: string
  band: string
  track: 'A' | 'B' | 'C' | null
  trackConfidence: number
  createdAt: string
  decision: string | null
  reviewedBy: string | null
  reviewedAt: string | null
}

/** A reviewer's call on a founder who is only in the game, kept by phone number. */
export interface GameOnlyReview {
  phone: string
  decision: string | null
  note: string | null
  reviewedBy: string | null
  reviewedAt: string | null
}

export interface Founder {
  /** the founder page's address: phone digits, or c-<candidate id> for a registration with no readable phone */
  slug: string
  source: Source
  name: string
  phone: string | null
  email: string
  state: string
  district: string
  /** the earliest we heard of them: game signup or registration */
  firstSeenAt: string
  game: GameFounder | null
  registration: RegistrationFounder | null
  /** a registration's decision lives on its assessment (the platform export reads it); a game-only founder's, by phone */
  review: { decision: Decision | null; reviewedBy: string | null; reviewedAt: string | null; kept: 'registration' | 'game' }
  /** the recommended track: the game's when it has one (it saw how they played), else the registration's */
  track: 'A' | 'B' | 'C' | null
}

const DECISIONS = new Set(['advance', 'hold', 'needs_info'])
const asDecision = (d: string | null | undefined): Decision | null => (d && DECISIONS.has(d) ? (d as Decision) : null)
const earliest = (...xs: Array<string | null | undefined>) =>
  xs.filter((x): x is string => !!x).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? new Date(0).toISOString()

export function mergeFounders(
  game: GameFounder[],
  registrations: RegistrationFounder[],
  gameReviews: GameOnlyReview[] = [],
): Founder[] {
  const reviews = new Map(gameReviews.map((r) => [r.phone, r]))
  const byPhone = new Map<string, GameFounder>()
  for (const g of game) {
    const k = phoneKey(g.phone)
    if (k && !byPhone.has(k)) byPhone.set(k, g)
  }

  const out: Founder[] = []
  const matched = new Set<string>()

  for (const r of registrations) {
    const k = phoneKey(r.phone)
    // two registrations on one number: the game half goes with the first only
    const g = k && !matched.has(k) ? byPhone.get(k) ?? null : null
    if (g && k) matched.add(k)
    out.push({
      slug: k ? phoneSlug(k) : `c-${r.candidateId}`,
      source: g ? 'both' : 'registration',
      name: r.name?.trim() || g?.name?.trim() || 'Unnamed founder',
      phone: k,
      email: r.email || g?.email || '',
      state: r.state && r.state !== 'Unknown' ? r.state : g?.state || '',
      district: r.district || g?.district || '',
      firstSeenAt: earliest(r.createdAt, g?.signedUpAt),
      game: g,
      registration: r,
      review: { decision: asDecision(r.decision), reviewedBy: r.reviewedBy, reviewedAt: r.reviewedAt, kept: 'registration' },
      track: g?.track?.track ?? r.track,
    })
  }

  for (const [k, g] of byPhone) {
    if (matched.has(k)) continue
    const rv = reviews.get(k)
    out.push({
      slug: phoneSlug(k),
      source: 'game',
      name: g.name?.trim() || 'Unnamed founder',
      phone: k,
      email: g.email || '',
      state: g.state,
      district: g.district,
      firstSeenAt: g.signedUpAt,
      game: g,
      registration: null,
      review: { decision: asDecision(rv?.decision), reviewedBy: rv?.reviewedBy ?? null, reviewedAt: rv?.reviewedAt ?? null, kept: 'game' },
      track: g.track?.track ?? null,
    })
  }

  // a game founder with no readable phone can't be matched or reviewed by number: listed so nobody goes missing
  for (const g of game) {
    if (phoneKey(g.phone)) continue
    out.push({
      slug: '', source: 'game', name: g.name?.trim() || 'Unnamed founder', phone: null, email: g.email || '', state: g.state, district: g.district,
      firstSeenAt: g.signedUpAt, game: g, registration: null, review: { decision: null, reviewedBy: null, reviewedAt: null, kept: 'game' }, track: g.track?.track ?? null,
    })
  }

  return out.sort((a, b) => Date.parse(b.firstSeenAt) - Date.parse(a.firstSeenAt))
}

export interface FounderFilters {
  q?: string
  source?: Source
  review?: 'unreviewed' | 'reviewed' | Decision
  state?: string
  track?: 'A' | 'B' | 'C' | 'none'
  game?: GameFounder['gameStatusKey']
  sort?: 'newest' | 'oldest' | 'name' | 'readiness'
  /** how the page shows them, not which: 'team' is the eight columns the team asked for */
  view?: 'team'
}

const SOURCES = new Set(['both', 'game', 'registration'])
const REVIEWS = new Set(['unreviewed', 'reviewed', 'advance', 'hold', 'needs_info'])
const TRACKS = new Set(['A', 'B', 'C', 'none'])
const GAME_KEYS = new Set(['sent', 'finished', 'closed', 'playing', 'none'])
const SORTS = new Set(['newest', 'oldest', 'name', 'readiness'])

/** Filters from the address bar; anything unknown is dropped, never trusted. */
export function parseFounderFilters(params: Record<string, string | string[] | undefined>): FounderFilters {
  const one = (k: string) => {
    const v = params[k]
    const s = (Array.isArray(v) ? v[0] : v)?.trim()
    return s ? s : undefined
  }
  const pick = <T extends string>(k: string, allowed: Set<string>) => {
    const v = one(k)
    return v && allowed.has(v) ? (v as T) : undefined
  }
  return {
    q: one('q')?.slice(0, 100),
    source: pick('source', SOURCES),
    review: pick('review', REVIEWS),
    state: one('state')?.slice(0, 60),
    track: pick('track', TRACKS),
    game: pick('game', GAME_KEYS),
    sort: pick('sort', SORTS),
    view: one('view') === 'team' ? 'team' : undefined,
  }
}

export function filterFounders(list: Founder[], f: FounderFilters): Founder[] {
  const q = f.q?.toLowerCase()
  const qDigits = f.q?.replace(/\D/g, '') ?? ''
  const rows = list.filter((x) => {
    if (f.source && x.source !== f.source) return false
    if (f.state && x.state.toLowerCase() !== f.state.toLowerCase()) return false
    if (f.track && (f.track === 'none' ? x.track !== null : x.track !== f.track)) return false
    if (f.game && (x.game?.gameStatusKey ?? null) !== f.game) return false
    if (f.review) {
      const d = x.review.decision
      if (f.review === 'unreviewed' ? d !== null : f.review === 'reviewed' ? d === null : d !== f.review) return false
    }
    if (q) {
      const hay = [x.name, x.email, x.district, x.state, x.game?.businessName, x.game?.sector].join(' ').toLowerCase()
      const phoneHit = qDigits.length >= 4 && (x.phone ?? '').replace(/\D/g, '').includes(qDigits)
      if (!hay.includes(q) && !phoneHit) return false
    }
    return true
  })
  const sort = f.sort ?? 'newest'
  if (sort === 'oldest') rows.reverse()
  if (sort === 'name') rows.sort((a, b) => a.name.localeCompare(b.name))
  if (sort === 'readiness') rows.sort((a, b) => (b.game?.readiness ?? -1) - (a.game?.readiness ?? -1))
  return rows
}

/** Counts for the source tabs and the review strip, over the list before filtering. */
export function countFounders(list: Founder[]) {
  const c = { all: list.length, both: 0, game: 0, registration: 0, reviewed: 0, advance: 0, hold: 0, needs_info: 0 }
  for (const x of list) {
    c[x.source]++
    if (x.review.decision) {
      c.reviewed++
      c[x.review.decision]++
    }
  }
  return c
}
