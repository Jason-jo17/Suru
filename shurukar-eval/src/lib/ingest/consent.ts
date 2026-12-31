/**
 * When a founder consented to share their registration with the ShuruKar
 * platform, read off one export row's metadata (extractMeta).
 *
 * The ShuruKar registration form has no consent question. The programme's rule
 * (decided 2026-12-30): a form the founder submitted is their consent, dated by
 * its submission time. In order:
 *   1. an explicit consent / consent_at column holding a readable date;
 *   2. a form whose Status (or, in some exports, Stage) is "Submitted": its
 *      submitted-at time, else its start time, else the time of the import;
 *   3. otherwise no consent: a form the founder never submitted is not shared.
 */

const SUBMITTED = /^submitted$/i
const IST_OFFSET_MIN = 330

/**
 * A time as the export writes it. ISO with a zone is taken as given; a time
 * without a zone, and Indian day-first dates (02/11/2026, 02-11-2026, 3:00 PM),
 * are read as IST. Anything else, or an impossible date, is null.
 */
export function parseExportTime(raw: string | undefined | null): Date | null {
  const s = (raw ?? '').trim()
  if (!s) return null

  // ISO with a zone (Z or +05:30): exact
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const d = new Date(s)
    return Number.isNaN(d.getTime()) ? null : d
  }

  let y: number, mo: number, da: number, rest: string
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ,]+(.*))?$/)
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[T ,]+(.*))?$/)
  if (iso) [y, mo, da, rest] = [+iso[1], +iso[2], +iso[3], iso[4] ?? '']
  else if (dmy) [y, mo, da, rest] = [+dmy[3], +dmy[2], +dmy[1], dmy[4] ?? '']
  else return null

  let h = 0, mi = 0, se = 0
  if (rest.trim()) {
    const t = rest.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(am|pm)?$/i)
    if (!t) return null
    ;[h, mi, se] = [+t[1], +t[2], t[3] ? +t[3] : 0]
    const ap = t[4]?.toLowerCase()
    if (ap) {
      if (h < 1 || h > 12) return null
      if (ap === 'pm' && h !== 12) h += 12
      if (ap === 'am' && h === 12) h = 0
    }
  }
  if (mo < 1 || mo > 12 || da < 1 || da > 31 || h > 23 || mi > 59 || se > 59) return null
  const utc = Date.UTC(y, mo - 1, da, h, mi, se)
  const check = new Date(utc)
  // 31/02 rolls over into March: not a real date
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== da) return null
  return new Date(utc - IST_OFFSET_MIN * 60_000)
}

/** The founder's consent time, or null when this row carries no consent. */
export function consentFrom(meta: Record<string, string>, now: Date = new Date()): Date | null {
  const explicit = parseExportTime(meta.consent_at)
  if (explicit) return explicit

  const submitted = SUBMITTED.test((meta.form_status ?? '').trim()) || SUBMITTED.test((meta.form_stage ?? '').trim())
  if (!submitted) return null
  return parseExportTime(meta.timestamp) ?? parseExportTime(meta.started_at) ?? now
}
