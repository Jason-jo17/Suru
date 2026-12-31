/**
 * Phone and email from the registration form, normalised to the keys the
 * ShuruKar platform matches on. Kept free of Prisma so it can be tested with tsx.
 */

/**
 * E.164, assuming India for a bare national number. Accepts "98765 43210",
 * "+91-98765-43210", "09876543210" and "919876543210". Anything else is null:
 * a wrong number must not match someone else's account.
 */
export function toE164(raw: string | null | undefined): string | null {
  const s = (raw ?? '').trim()
  if (!s) return null
  const digits = s.replace(/\D/g, '')
  if (s.startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`
  if (/^0[6-9]\d{9}$/.test(digits)) return `+91${digits.slice(1)}`
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`
  return null
}

/** Lower-case and trimmed; null unless it looks like one address. */
export function normalizeEmail(raw: string | null | undefined): string | null {
  const s = (raw ?? '').trim().toLowerCase()
  return /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(s) ? s : null
}
