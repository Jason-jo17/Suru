'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  saveReviewerNote,
  updateReviewerDecision,
  type ReviewerDecision,
} from '@/actions/reviewerAction'
import { saveGameFounderDecision, saveGameFounderNote } from '@/actions/founderReviewAction'

interface Props {
  /** a registration: the decision is kept on its latest assessment */
  candidateId?: string
  /** a founder only in the game: the decision is kept by phone number */
  phone?: string
  currentDecision: string | null
  currentNote: string | null
  reviewedBy: string | null
  reviewedAt: string | null
}

const OPTIONS: Array<{ value: ReviewerDecision; label: string; key: string; tone: string }> = [
  {
    value: 'advance',
    label: 'Advance',
    key: 'a',
    tone: 'border-emerald-500/50 text-emerald-700 hover:bg-emerald-500/10 data-[active=true]:bg-emerald-500/20',
  },
  {
    value: 'hold',
    label: 'Hold',
    key: 'h',
    tone: 'border-amber-500/50 text-amber-700 hover:bg-amber-500/10 data-[active=true]:bg-amber-500/20',
  },
  {
    value: 'needs_info',
    label: 'Needs info',
    key: 'i',
    tone: 'border-indigo-500/50 text-indigo-700 hover:bg-indigo-500/10 data-[active=true]:bg-indigo-500/20',
  },
]

/** Reviewers type their name once per browser; every decision after carries it. */
const NAME_KEY = 'shurukar.reviewerName'

export default function ReviewerActionBar({
  candidateId,
  phone,
  currentDecision,
  currentNote,
  reviewedBy,
  reviewedAt,
}: Props) {
  const [decision, setDecision] = useState(currentDecision)
  const [note, setNote] = useState(currentNote ?? '')
  const [who, setWho] = useState(reviewedBy ?? '')
  const [status, setStatus] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const noteRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (who) return
    try {
      const saved = window.localStorage.getItem(NAME_KEY)
      if (saved) setWho(saved)
    } catch {
      // storage blocked: the field stays empty
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const rememberName = (name: string) => {
    try {
      if (name.trim()) window.localStorage.setItem(NAME_KEY, name.trim())
    } catch {
      // storage blocked: nothing to remember
    }
  }

  const decide = useCallback(
    (value: ReviewerDecision | null) =>
      candidateId
        ? updateReviewerDecision(candidateId, value, note, who)
        : saveGameFounderDecision(phone ?? '', value, note, who),
    [candidateId, phone, note, who],
  )

  const act = useCallback(
    async (value: ReviewerDecision) => {
      setPending(true)
      setStatus(null)
      const result = await decide(value)
      setPending(false)
      if (result.success) {
        rememberName(who)
        setDecision(value)
        setStatus(`Recorded "${value.replace('_', ' ')}".`)
      } else {
        setStatus(result.error ?? 'Could not record the decision.')
      }
    },
    [decide, who],
  )

  const onlyNote = useCallback(async () => {
    setPending(true)
    setStatus(null)
    const result = candidateId
      ? await saveReviewerNote(candidateId, note, who)
      : await saveGameFounderNote(phone ?? '', note, who)
    setPending(false)
    if (result.success) rememberName(who)
    setStatus(result.success ? 'Note saved.' : (result.error ?? 'Could not save the note.'))
  }, [candidateId, phone, note, who])

  // A reviewer doing 200 of these will not use a mouse.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (['INPUT', 'TEXTAREA'].includes(target.tagName)) return
      if (e.metaKey || e.ctrlKey || e.altKey) return

      const key = e.key.toLowerCase()
      if (key === 'n') {
        e.preventDefault()
        noteRef.current?.focus()
        return
      }
      const option = OPTIONS.find((o) => o.key === key)
      if (option) {
        e.preventDefault()
        void act(option.value)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [act])

  return (
    <div className="bg-surface border border-line rounded-card shadow-card p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-lg font-semibold">Reviewer decision</h3>
          <p className="text-[11px] text-ink-3 mt-0.5">
            {candidateId
              ? 'This is the calibration set — thresholds are set by comparing these calls against the model\u2019s bands.'
              : 'Only in the game, so Laya has not scored them. This decision is kept with their phone number.'}
          </p>
        </div>
        {decision && (
          <span className="text-[11px] font-mono text-ink-2">
            current: <span className="text-ink">{decision.replace('_', ' ')}</span>
            {reviewedAt ? ` · ${reviewedAt}` : ''}
            {reviewedBy ? ` · ${reviewedBy}` : ''}
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {OPTIONS.map((o) => (
          <button
            key={o.value}
            type="button"
            disabled={pending}
            data-active={decision === o.value}
            onClick={() => void act(o.value)}
            className={`px-3 py-1.5 rounded border text-xs font-semibold transition-colors disabled:opacity-50 ${o.tone}`}
          >
            {o.label} <kbd className="ml-1.5">{o.key.toUpperCase()}</kbd>
          </button>
        ))}
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="text-[11px] text-ink-2 font-mono">
          Note <kbd>N</kbd> — why, in your words. Especially where you disagree with the band.
        </span>
        <textarea
          ref={noteRef}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          placeholder="e.g. capped by problem_evidence, but the proximity answer makes the lived claim credible — advancing anyway."
          className="w-full bg-canvas border border-line rounded p-2.5 text-xs font-sans text-ink placeholder:text-ink-4 focus:outline-none focus:border-indigo-400 resize-y"
        />
      </label>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={who}
          onChange={(e) => setWho(e.target.value)}
          aria-label="Your name"
          placeholder="your name"
          className="bg-canvas border border-line rounded px-2.5 py-1.5 text-xs font-mono text-ink placeholder:text-ink-4 focus:outline-none focus:border-indigo-400"
        />
        <button
          type="button"
          disabled={pending}
          onClick={() => void onlyNote()}
          className="px-3 py-1.5 rounded border border-line-strong text-xs text-ink-2 hover:bg-muted disabled:opacity-50"
        >
          Save note only
        </button>
        {decision && (
          <button
            type="button"
            disabled={pending}
            onClick={async () => {
              setPending(true)
              const result = await decide(null)
              setPending(false)
              if (result.success) {
                setDecision(null)
                setStatus('Decision cleared.')
              }
            }}
            className="px-3 py-1.5 rounded border border-line-strong text-xs text-ink-3 hover:bg-muted disabled:opacity-50"
          >
            Clear decision
          </button>
        )}
        {status && <span className="text-[11px] font-mono text-indigo-700">{status}</span>}
      </div>
    </div>
  )
}
