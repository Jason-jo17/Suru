/**
 * Read-only export of registrations and their latest assessment, for the
 * ShuruKar platform's onboarding prefill (platform spec §8.4).
 *
 * GET /api/export/candidates?since=<iso>, header x-export-key = EXPORT_API_KEY.
 *
 * Kept free of Next and Prisma imports so it can be tested with plain tsx.
 *
 * Contact details: the intake maps the phone and email columns
 * (contact_phone, contact_email in fieldMap.ts) but never stores them, so this
 * export has no phone or email to send. Each row says so with
 * `email: null, phone: null`; the platform then matches a registration by
 * hand (admin "attach to account") until SURU stores them.
 */
import { timingSafeEqual } from 'node:crypto'
import { FIELD_IDS, type FieldId } from '../ingest/fieldMap'

export const EXPORT_PAGE = 1000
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

/** The shape read from the database: one candidate, its answers and its latest assessment. */
export interface CandidateForExport {
  id: string
  externalId: string
  state: string
  district: string
  block: string
  persona: string
  declaredStage: string
  createdAt: Date
  responses: Array<{ fieldId: string; value: string }>
  assessments: Array<{
    id: string
    band: string
    founderProblem: number | null
    problemSolution: number | null
    solutionMarket: number | null
    scenario: string | null
    needsHuman: boolean
    confidence: number | null
    flags: string
    explanation: string
    createdAt: Date
    layaRunId: string | null
  }>
  layaAnswers?: string | null
}

export interface ExportedCandidate {
  id: string
  externalId: string
  /** Not stored by SURU (see the note at the top). Always null for now. */
  email: null
  phone: null
  created_at: string
  fields: Partial<Record<FieldId, string>>
  assessment: null | {
    id: string
    band: string
    scenario: string | null
    founderProblem: number | null
    problemSolution: number | null
    solutionMarket: number | null
    needsHuman: boolean
    confidence: number | null
    flags: string[]
    explanation: string[]
    /** The model's chosen label per question, e.g. { founder_proximity: 'lived' }. */
    labels: Record<string, string>
    assessed_at: string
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

const KNOWN = new Set<string>(FIELD_IDS)

/** One candidate as the platform receives it: the registration fields by stable id, and the latest assessment. */
export function exportCandidate(c: CandidateForExport): ExportedCandidate {
  const fields: Partial<Record<FieldId, string>> = {}
  for (const r of c.responses) if (KNOWN.has(r.fieldId)) fields[r.fieldId as FieldId] = r.value
  // The candidate row holds a few answers in its own columns; they fill only what the responses did not.
  const fromRow: Array<[FieldId, string]> = [
    ['state', c.state === 'Unknown' ? '' : c.state],
    ['district', c.district],
    ['block', c.block],
    ['persona', c.persona],
    ['declared_stage', c.declaredStage],
  ]
  for (const [k, v] of fromRow) if (!fields[k] && v) fields[k] = v
  const a = c.assessments[0]
  return {
    id: c.id,
    externalId: c.externalId,
    email: null,
    phone: null,
    created_at: c.createdAt.toISOString(),
    fields,
    assessment: a
      ? {
          id: a.id,
          band: a.band,
          scenario: a.scenario,
          founderProblem: a.founderProblem,
          problemSolution: a.problemSolution,
          solutionMarket: a.solutionMarket,
          needsHuman: a.needsHuman,
          confidence: a.confidence,
          flags: parseList(a.flags),
          explanation: parseList(a.explanation),
          labels: labelsOf(c.layaAnswers),
          assessed_at: a.createdAt.toISOString(),
        }
      : null,
  }
}

/** The cursor for the next page: the newest change seen (a registration or an assessment). */
export function nextCursor(rows: CandidateForExport[]): string | null {
  let max = 0
  for (const c of rows) {
    max = Math.max(max, c.createdAt.getTime())
    for (const a of c.assessments) max = Math.max(max, a.createdAt.getTime())
  }
  return max ? new Date(max).toISOString() : null
}
