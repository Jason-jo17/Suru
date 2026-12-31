'use server'

import { revalidatePath } from 'next/cache'
import { prisma } from '@/lib/db'
import { phoneKey, phoneSlug } from '@/lib/founders/phone'
import type { ReviewerDecision } from './reviewerAction'

const DECISIONS: ReviewerDecision[] = ['advance', 'hold', 'needs_info']
const NOTE_MAX = 4000

/**
 * A reviewer's call on a founder who is only in the Runway 36 game. They have
 * no registration here, so there is no assessment to hold it: it is kept by
 * phone number. Founders with a registration use updateReviewerDecision.
 */
export async function saveGameFounderDecision(
  phone: string,
  decision: ReviewerDecision | null,
  note?: string,
  reviewedBy?: string,
): Promise<{ success: boolean; error?: string }> {
  const key = phoneKey(phone)
  if (!key) return { success: false, error: 'That phone number is not valid.' }
  if (decision !== null && !DECISIONS.includes(decision)) return { success: false, error: `Unknown decision: ${decision}` }
  const trimmed = note?.trim().slice(0, NOTE_MAX)
  try {
    const before = await prisma.founderReview.findUnique({ where: { phone: key } })
    const data = {
      decision,
      // an empty note must not wipe one that is already there
      note: trimmed ? trimmed : before?.note ?? null,
      reviewedBy: reviewedBy?.trim().slice(0, 80) || before?.reviewedBy || 'unattributed',
      reviewedAt: decision === null ? null : new Date(),
    }
    await prisma.founderReview.upsert({ where: { phone: key }, update: data, create: { phone: key, ...data } })
    revalidatePath(`/founders/${phoneSlug(key)}`)
    revalidatePath('/founders')
    return { success: true }
  } catch (error) {
    console.error('Failed to record a game founder decision:', error)
    return { success: false, error: 'Could not save. Try again.' }
  }
}

/** A note without a decision, so a reviewer can park a thought. */
export async function saveGameFounderNote(
  phone: string,
  note: string,
  reviewedBy?: string,
): Promise<{ success: boolean; error?: string }> {
  const key = phoneKey(phone)
  if (!key) return { success: false, error: 'That phone number is not valid.' }
  const trimmed = note.trim().slice(0, NOTE_MAX)
  try {
    const before = await prisma.founderReview.findUnique({ where: { phone: key } })
    const data = { note: trimmed === '' ? null : trimmed, reviewedBy: reviewedBy?.trim().slice(0, 80) || before?.reviewedBy || null }
    await prisma.founderReview.upsert({ where: { phone: key }, update: data, create: { phone: key, ...data } })
    revalidatePath(`/founders/${phoneSlug(key)}`)
    return { success: true }
  } catch (error) {
    console.error('Failed to save a game founder note:', error)
    return { success: false, error: 'Could not save. Try again.' }
  }
}
