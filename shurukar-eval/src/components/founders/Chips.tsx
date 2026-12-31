import type { Decision, Founder } from '@/lib/founders/merge'

const CHIP = 'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-4 whitespace-nowrap'

/** Where we know them from: the game, the registration, or both. */
export function SourceChips({ source }: { source: Founder['source'] }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {source !== 'registration' && <span className={`${CHIP} border-brand/20 bg-brand-soft text-brand`}>Game</span>}
      {source !== 'game' && <span className={`${CHIP} border-line-strong bg-surface-2 text-ink-2`}>Registration</span>}
    </span>
  )
}

const DECISION_STYLE: Record<Decision, { label: string; cls: string }> = {
  advance: { label: 'Advance', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  hold: { label: 'Hold', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
  needs_info: { label: 'Needs info', cls: 'border-indigo-200 bg-indigo-50 text-indigo-800' },
}

export function DecisionChip({ decision }: { decision: Decision | null }) {
  if (!decision) return <span className="text-xs text-ink-3">Not reviewed</span>
  const d = DECISION_STYLE[decision]
  return <span className={`${CHIP} ${d.cls}`}>{d.label}</span>
}

export const TRACK_NAME = { A: 'Shuruaat', B: 'Udaan', C: 'Vistaar' } as const

export function TrackText({ track }: { track: 'A' | 'B' | 'C' | null }) {
  if (!track) return <span className="text-ink-3">—</span>
  return (
    <span className="whitespace-nowrap">
      <span className="font-semibold text-ink">{track}</span> <span className="text-ink-2">{TRACK_NAME[track]}</span>
    </span>
  )
}
