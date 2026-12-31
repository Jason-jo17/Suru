/**
 * One founder, one key: the phone number in E.164 (+91XXXXXXXXXX).
 *
 * The game stores +91 numbers; the registration export stores whatever the
 * founder typed (10 digits, with 0 or 91 in front, spaces, dashes). Both are
 * read the same way here so the two sides match.
 */
export function phoneKey(raw: string | null | undefined): string | null {
  if (!raw) return null
  const s = String(raw).trim()
  const digits = s.replace(/\D/g, '')
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`
  if (/^0[6-9]\d{9}$/.test(digits)) return `+91${digits.slice(1)}`
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`
  // another country's number, written with its + code
  if (s.startsWith('+') && digits.length >= 8 && digits.length <= 15) return `+${digits}`
  return null
}

/** The founder page's address for a phone key: digits only, so it needs no escaping. */
export const phoneSlug = (key: string) => key.replace(/\D/g, '')

/** Back from the founder page's address to the phone key. */
export const phoneFromSlug = (slug: string): string | null => (/^\d{8,15}$/.test(slug) ? `+${slug}` : null)

/** "+91 98123 45678" for reading; other numbers as stored. */
export function formatPhone(key: string | null): string {
  if (!key) return ''
  const m = key.match(/^\+91(\d{5})(\d{5})$/)
  return m ? `+91 ${m[1]} ${m[2]}` : key
}
