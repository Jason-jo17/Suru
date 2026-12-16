import Link from 'next/link'
import { TRACK_INFO, type CandidateRecommendation, type Track } from '@/lib/recommend/track'

interface Props {
  recs: CandidateRecommendation[]
  /** The current filters as query params, without page or track. */
  baseParams: Record<string, string>
  activeTrack?: string
  scanned: number
  scanLimit: number
}

const TONE: Record<Track, string> = {
  A: 'bg-amber-50 border-amber-200 text-amber-950',
  B: 'bg-sky-50 border-sky-200 text-sky-950',
  C: 'bg-emerald-50 border-emerald-200 text-emerald-950',
}

const href = (params: Record<string, string>) => `/candidates?${new URLSearchParams(params).toString()}`

/**
 * How the filtered founders split across the programme's tracks, as the
 * recommender suggests. Each count filters the list; nothing here is official
 * until a reviewer accepts it.
 */
export default function TrackSummary({ recs, baseParams, activeTrack, scanned, scanLimit }: Props) {
  const of = (t: Track | null) => recs.filter((r) => r.track === t)
  const human = recs.filter((r) => r.needsHuman).length
  const lanes = [1, 2, 3].map((l) => of('B').filter((r) => r.udaanLane === l).length)
  const csv = `/api/export?${new URLSearchParams({ ...baseParams, ...(activeTrack ? { track: activeTrack } : {}), view: 'tracks' }).toString()}`
  const isBihar = baseParams.state === 'Bihar'

  const tile = (key: string, title: string, sub: string, count: number, extra: string | null, tone: string) => {
    const active = activeTrack === key
    return (
      <Link
        key={key}
        href={active ? href(baseParams) : href({ ...baseParams, track: key })}
        className={`rounded-card border px-4 py-3 transition-shadow hover:shadow-card ${tone} ${active ? 'ring-2 ring-accent' : ''}`}
        title={active ? 'Show all tracks' : `Show only ${title}`}
      >
        <span className="block text-xs font-semibold uppercase tracking-wide opacity-70">{title}</span>
        <span className="block font-display text-3xl font-semibold leading-tight mt-1">{count}</span>
        <span className="block text-xs opacity-80 mt-0.5">{sub}</span>
        {extra && <span className="block text-[11px] opacity-70 mt-1">{extra}</span>}
      </Link>
    )
  }

  return (
    <section className="bg-surface border border-line rounded-card shadow-card p-4 md:p-5 mb-6">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="font-display text-xl font-semibold">Track recommendations</h2>
          <p className="text-sm text-ink-3 mt-0.5 max-w-3xl">
            {recs.length} founders in this view{baseParams.state ? ` (${baseParams.state})` : ''}. Suggested from the
            registration and the SURU assessment by the programme&apos;s recommender: the most cautious confident answer,
            then at most one step down. A reviewer makes a track official.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isBihar && (
            <Link
              href={href({ ...baseParams, state: 'Bihar' })}
              className="rounded-full border border-line-strong px-4 py-2 text-sm text-ink-2 hover:bg-muted"
            >
              Bihar only
            </Link>
          )}
          <a
            href={csv}
            className="inline-flex items-center gap-2 rounded-full bg-accent hover:bg-accent-hover text-white px-4 py-2 text-sm font-semibold shadow-sm transition-colors"
          >
            <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            Download track CSV
          </a>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {(['A', 'B', 'C'] as Track[]).map((t) => {
          const list = of(t)
          const needs = list.filter((r) => r.needsHuman).length
          return tile(
            t,
            `Track ${t} · ${TRACK_INFO[t].name}`,
            TRACK_INFO[t].stage,
            list.length,
            t === 'B' && list.length
              ? `Lane 1: ${lanes[0]} · Lane 2: ${lanes[1]} · Lane 3: ${lanes[2]}${needs ? ` · ${needs} need a person` : ''}`
              : needs
                ? `${needs} need a person`
                : null,
            TONE[t],
          )
        })}
        {tile('human', 'Needs a person', 'Engines disagree or evidence is thin', human, 'Across all tracks', 'bg-indigo-50 border-indigo-200 text-indigo-950')}
        {tile('none', 'No recommendation', 'No engine suggested a stage', of(null).length, 'Mostly unfinished forms', 'bg-surface-2 border-line text-ink')}
      </div>

      <p className="text-[11px] text-ink-4 mt-3">
        Track C needs 3+ paying customers, revenue proof and 2+ people besides the founder; the registration carries no
        revenue proof, so founders in market land in Udaan lane 3 until a reviewer sees it. Udaan lanes are suggestions;
        the proof-of-work diagnosis sets the real lane. The Runway 36 game adds its own recommendation on the game&apos;s side.
        {scanned >= scanLimit && ` Counts cover the first ${scanLimit} founders of this filter.`}
      </p>
    </section>
  )
}
