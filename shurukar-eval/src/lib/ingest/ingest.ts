import { prisma } from '../db'
import type { Candidate } from '@prisma/client'
import { assertAllMapped, extractMeta, normalizeRecord } from './fieldMap'
import { seedBankFromAnswers, upsertSeedBankRecord } from '../seedbank'
import { normalizeEmail, toE164 } from './contact'
import { consentFrom } from './consent'
import {
  detectLanguage,
  normalizeAnswerValues,
  personaSlug,
  stageSlug,
  titleCase,
} from './normalizeValues'

/**
 * Stage 1 — ingest.
 *
 * Headers are validated against the field map before anything is written: an
 * unmapped column is data loss that looks exactly like an unanswered question,
 * so it stops the import rather than being skipped.
 */

export interface IngestResult {
  candidate: Candidate
  fieldsStored: number
  seedBankComplete: boolean
}

function deriveExternalId(
  record: Record<string, string>,
  meta: Record<string, string>,
  index: number,
): string {
  const declared = (meta.external_id || '').trim()
  if (declared) return declared
  const name = (record.name || '').trim()
  if (name) return `${name.replace(/\s+/g, '-').toLowerCase()}-${index}`
  return `cand-${index}`
}

export async function ingestCandidate(
  rawRecord: Record<string, string>,
  index: number,
  opts: { externalId?: string } = {},
): Promise<IngestResult> {
  assertAllMapped(Object.keys(rawRecord))

  const answers = normalizeAnswerValues(normalizeRecord(rawRecord))
  const meta = extractMeta(rawRecord)
  const externalId = opts.externalId || deriveExternalId(answers, meta, index)

  // "I started something before, it is closed now" is the founder telling us
  // exactly this; carry it to the field the distiller already reads.
  if (!answers.prior_venture_closed && personaSlug(answers.persona) === 'prior_founder') {
    answers.prior_venture_closed = 'yes — started something before, it is closed now'
  }

  // A submitted form is consent (consent.ts). A row without consent never takes
  // back one already stored: an older or partial re-export must not un-share a founder.
  const consentAt = consentFrom(meta)
  const pin = answers.pin_code?.trim()

  const profile = {
    state: titleCase(answers.state) || 'Unknown',
    district: titleCase(answers.district) || 'Unknown',
    // The registration form asks a PIN code, not a block; it is the nearest
    // locality the export carries.
    block: answers.block?.trim() || (pin ? `PIN ${pin}` : 'Unknown'),
    persona: personaSlug(answers.persona),
    declaredStage: stageSlug(answers.declared_stage),
    language:
      (meta.language || '').trim().toLowerCase() || detectLanguage(answers),
  }

  const candidate = await prisma.candidate.upsert({
    where: { externalId },
    update: consentAt ? { ...profile, consentAt } : profile,
    create: { externalId, ...profile, consentAt },
  })

  // Contact details go to their own table, never beside the answers: the
  // dossier is built from RawResponse and must not carry a phone or email.
  // A re-import without them leaves what is stored alone.
  const phone = toE164(meta.contact_phone)
  const email = normalizeEmail(meta.contact_email)
  if (phone || email) {
    await prisma.candidateContact.upsert({
      where: { candidateId: candidate.id },
      update: { phone, email },
      create: { candidateId: candidate.id, phone, email },
    })
  }

  // Raw answers are replaced wholesale, so a re-import of a corrected export
  // cannot leave a stale answer behind beside the new one.
  await prisma.rawResponse.deleteMany({ where: { candidateId: candidate.id } })
  const rows = Object.entries(answers)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([fieldId, value]) => ({ candidateId: candidate.id, fieldId, value: String(value) }))
  if (rows.length > 0) await prisma.rawResponse.createMany({ data: rows })

  // The SEED Bank record is written here, not in the pipeline: it must survive
  // a founder who stopped answering and a model that is down.
  const seed = await upsertSeedBankRecord(
    candidate.id,
    seedBankFromAnswers(answers, candidate),
  )

  return { candidate, fieldsStored: rows.length, seedBankComplete: seed.complete }
}
