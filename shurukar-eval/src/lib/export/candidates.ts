/**
 * Read-only export of registrations, their latest assessment and the reviewer's
 * decision, for the ShuruKar platform's onboarding prefill and track
 * recommendation ("What ShuruKar needs from the SURU eval app", section 1).
 *
 * GET /api/export/candidates?since=<iso>&limit=<1-500>
 * GET /api/export/candidates?cursor=<next>&limit=<1-500>
 * header x-export-key = EXPORT_API_KEY
 *
 * Only registrations with consent (consentAt set) are exported. Records come
 * oldest change first; `updated_at` moves on re-ingest, re-score and a reviewer
 * decision. No reviewer notes, dossiers, prompts or raw model output leave here.
 *
 * Kept free of Next and Prisma imports so it can be tested with plain tsx.
 */
import { timingSafeEqual } from 'node:crypto'
import { FIELD_IDS, type FieldId } from '../ingest/fieldMap'

export const MAX_LIMIT = 500
export const MIN_KEY_LENGTH = 16

export type KeyCheck = 'ok' | 'not_configured' | 'wrong'

/** Constant-time compare. A key shorter than MIN_KEY_LENGTH keeps the export closed. */
export function checkExportKey(given: string | null, configured: string | undefined): KeyCheck {
  const want = configured ?? ''
  if (want.length < MIN_KEY_LENGTH) return 'not_configured'
  const a = Buffer.from(given ?? '')
  const b = Buffer.from(want)
  return a.length === b.length && timingSafeEqual(a, b) ? 'ok' : 'wrong'
}

/** Parses `since`. Missing means "from the start"; anything unreadable is null. */
export function parseSince(raw: string | null): Date | null {
  if (!raw) return new Date(0)
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Parses `limit`: missing is MAX_LIMIT, above it is capped, anything not a positive integer is null. */
export function parseLimit(raw: string | null): number | null {
  if (raw === null || raw === '') return MAX_LIMIT
  if (!/^\d+$/.test(raw)) return null
  const n = Number(raw)
  return n >= 1 ? Math.min(n, MAX_LIMIT) : null
}

/**
 * The page cursor: the last record's change time and id. Two records can share
 * a millisecond, so `since` alone could drop one at a page edge; the id breaks the tie.
 */
export interface Cursor {
  at: Date
  id: string
}

export function encodeCursor(c: Cursor): string {
  return Buffer.from(`${c.at.toISOString()}|${c.id}`, 'utf8').toString('base64url')
}

export function decodeCursor(raw: string): Cursor | null {
  const s = Buffer.from(raw, 'base64url').toString('utf8')
  const bar = s.indexOf('|')
  if (bar === -1) return null
  const at = new Date(s.slice(0, bar))
  const id = s.slice(bar + 1)
  return Number.isNaN(at.getTime()) || !id ? null : { at, id }
}

/** A fixed-window limiter per client address, kept in memory. One per route module. */
export class WindowLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>()
  constructor(private readonly max: number, private readonly windowMs: number) {}
  allow(key: string, now = Date.now()): boolean {
    if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k)
    const h = this.hits.get(key)
    if (!h || h.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs })
      return true
    }
    if (h.count >= this.max) return false
    h.count++
    return true
  }
}

/** The shape read from the database: one candidate, its contact, answers and latest assessment. */
export interface CandidateForExport {
  id: string
  externalId: string
  state: string
  district: string
  block: string
  persona: string
  declaredStage: string
  language: string
  consentAt: Date | null
  updatedAt: Date
  contact: {
    phone: string | null
    email: string | null
    phoneVerifiedAt: Date | null
    emailVerifiedAt: Date | null
  } | null
  responses: Array<{ fieldId: string; value: string }>
  assessments: Array<{
    band: string
    scenario: string | null
    needsHuman: boolean
    flags: string
    explanation: string
    createdAt: Date
    layaRunId: string | null
    distillerVersion: string | null
    questionSetVersion: string | null
    reviewerDecision: string | null
    reviewedAt: Date | null
  }>
  layaAnswers?: string | null
}

/** The registration answers, keyed by field id. The name travels in `contact`. */
export const ANSWER_IDS = FIELD_IDS.filter((f): f is Exclude<FieldId, 'name'> => f !== 'name')
export type AnswerId = (typeof ANSWER_IDS)[number]

export interface ExportedCandidate {
  id: string
  external_id: string
  updated_at: string
  consent_at: string | null
  language: string
  contact: {
    name: string | null
    phone: string | null
    email: string | null
    phone_verified_at: string | null
    email_verified_at: string | null
  }
  /** Every answer field; null when the founder did not answer it. */
  answers: Record<AnswerId, string | null>
  assessment: null | {
    scenario: string | null
    band: string
    /** The model's chosen label per question, e.g. { founder_proximity: 'lived' }. */
    labels: Record<string, string>
    flags: string[]
    needs_human: boolean
    /** Reviewer-facing lines, built in code from the labels. */
    explanation: string[]
    scored_at: string
    distiller_version: string | null
    question_set_version: string | null
  }
  review: null | {
    decision: 'advance' | 'hold' | 'needs_info'
    reviewed_at: string | null
  }
}

const parseList = (s: string): string[] => {
  try {
    const v = JSON.parse(s)
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** Labels from a stored Laya answer set: the chosen option per question key. */
export function labelsOf(answersJson: string | null | undefined): Record<string, string> {
  if (!answersJson) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(answersJson)
  } catch {
    return {}
  }
  if (!parsed || typeof parsed !== 'object') return {}
  const out: Record<string, string> = {}
  for (const [key, a] of Object.entries(parsed as Record<string, unknown>)) {
    if (!a || typeof a !== 'object') continue
    const v = (a as { choice?: unknown; value?: unknown }).choice ?? (a as { value?: unknown }).value
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[key] = String(v)
  }
  return out
}

const DECISIONS = new Set(['advance', 'hold', 'needs_info'])
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null)

/** One candidate as the platform receives it. */
export function exportCandidate(c: CandidateForExport): ExportedCandidate {
  const byId = new Map<string, string>()
  for (const r of c.responses) if (r.value.trim() !== '') byId.set(r.fieldId, r.value)
  // The candidate row holds a few answers in its own columns; they fill only what the responses did not.
  const fromRow: Array<[AnswerId, string]> = [
    ['state', c.state === 'Unknown' ? '' : c.state],
    ['district', c.district === 'Unknown' ? '' : c.district],
    ['block', c.block === 'Unknown' ? '' : c.block],
    ['persona', c.persona],
    ['declared_stage', c.declaredStage],
  ]
  for (const [k, v] of fromRow) if (!byId.has(k) && v) byId.set(k, v)

  const answers = Object.fromEntries(ANSWER_IDS.map((f) => [f, byId.get(f) ?? null])) as Record<AnswerId, string | null>
  const a = c.assessments[0]
  return {
    id: c.id,
    external_id: c.externalId,
    updated_at: c.updatedAt.toISOString(),
    consent_at: iso(c.consentAt),
    language: c.language,
    contact: {
      name: byId.get('name')?.trim() || null,
      phone: c.contact?.phone ?? null,
      email: c.contact?.email ?? null,
      phone_verified_at: iso(c.contact?.phoneVerifiedAt),
      email_verified_at: iso(c.contact?.emailVerifiedAt),
    },
    answers,
    assessment: a
      ? {
          scenario: a.scenario,
          band: a.band,
          labels: labelsOf(c.layaAnswers),
          flags: parseList(a.flags),
          needs_human: a.needsHuman,
          explanation: parseList(a.explanation),
          scored_at: a.createdAt.toISOString(),
          distiller_version: a.distillerVersion,
          question_set_version: a.questionSetVersion,
        }
      : null,
    review:
      a?.reviewerDecision && DECISIONS.has(a.reviewerDecision)
        ? { decision: a.reviewerDecision as 'advance' | 'hold' | 'needs_info', reviewed_at: iso(a.reviewedAt) }
        : null,
  }
}
