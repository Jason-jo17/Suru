import Link from 'next/link'
import { BandChip } from '@/components/BandChip'
import { DecisionChip, SourceChips, TrackText } from '@/components/founders/Chips'
import { loadFounders } from '@/lib/founders/load'
import { countFounders, filterFounders, parseFounderFilters, type Founder, type FounderFilters } from '@/lib/founders/merge'
import { formatPhone } from '@/lib/founders/phone'
import { showAgo, showDate, showDateTime } from '@/lib/founders/format'
import { stagesDone } from '@/lib/founders/csv'

export const dynamic = 'force-dynamic'

const PER_PAGE = 50

const GAME_STATUS: Record<string, string> = {
  sent: 'Sent profile',
  finished: 'Finished, not sent',
  closed: 'Business closed',
  playing: 'Playing or stopped',
  none: 'No game started',
}

/** The address for these filters with some changed; page goes back to 1 unless given. */
function hrefWith(filters: FounderFilters, change: Partial<FounderFilters> & { page?: number }) {
  const merged: Record<string, string | number | undefined> = { ...filters, ...change }
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== '' && !(k === 'page' && v === 1)) p.set(k, String(v))
  const s = p.toString()
  return s ? `/founders?${s}` : '/founders'
}

export default async function FoundersPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const searchParams = await props.searchParams
  const filters = parseFounderFilters(searchParams)
  const pageParam = Number(Array.isArray(searchParams.page) ? searchParams.page[0] : searchParams.page)
  const { founders, game } = await loadFounders()

  const counts = countFounders(founders)
  const rows = filterFounders(founders, filters)
  const totalPages = Math.max(1, Math.ceil(rows.length / PER_PAGE))
  const page = Math.min(totalPages, Math.max(1, Number.isFinite(pageParam) ? Math.trunc(pageParam) : 1))
  const shown = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE)
  const states = [...new Set(founders.map((f) => f.state).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  const team = filters.view === 'team'
  const filtered = Object.entries(filters).some(([k, v]) => k !== 'view' && v !== undefined)
  const everyoneHref = team ? '/founders?view=team' : '/founders'
  const csvHref = `/api/founders/export${hrefWith(filters, {}).replace('/founders', '')}`

  const tabs: Array<{ label: string; value: FounderFilters['source']; count: number }> = [
    { label: 'Everyone', value: undefined, count: counts.all },
    { label: 'In both', value: 'both', count: counts.both },
    { label: 'Game only', value: 'game', count: counts.game },
    { label: 'Registration only', value: 'registration', count: counts.registration },
  ]
  const reviewLinks: Array<{ label: string; value: FounderFilters['review']; count: number }> = [
    { label: 'Not reviewed', value: 'unreviewed', count: counts.all - counts.reviewed },
    { label: 'Advance', value: 'advance', count: counts.advance },
    { label: 'Hold', value: 'hold', count: counts.hold },
    { label: 'Needs info', value: 'needs_info', count: counts.needs_info },
  ]

  return (
    <div className="min-h-screen text-ink px-4 py-6 md:px-10 md:py-10 flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="font-display text-4xl md:text-5xl font-semibold leading-tight text-balance">All founders</h1>
          <p className="text-base text-ink-2 mt-2 text-pretty">
            Everyone from the Runway 36 game and the ShuruKar registration, matched by phone number.
          </p>
          <p className="text-sm text-ink-3 mt-1">
            {game.ok ? (
              <>Game founders read live from the game, {showAgo(game.generatedAt)}.</>
            ) : (
              <>Registrations only for now.</>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
        <nav aria-label="How to show founders" className="inline-flex rounded-full border border-line-strong bg-surface p-1 text-sm">
          {([['Reviewer view', undefined], ['Team view', 'team']] as const).map(([label, v]) => {
            const active = filters.view === v
            return (
              <Link
                key={label}
                href={hrefWith(filters, { view: v })}
                aria-current={active ? 'true' : undefined}
                className={`rounded-full px-4 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                  active ? 'bg-brand text-brand-fg font-semibold' : 'text-ink-2 hover:text-ink'
                }`}
              >
                {label}
              </Link>
            )
          })}
        </nav>
        <a
          href={csvHref}
          className="inline-flex items-center gap-2 rounded-full bg-accent hover:bg-accent-hover text-white px-5 py-2.5 text-sm font-semibold shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
        >
          <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
          {team ? 'Download team CSV' : 'Download CSV'}
          {filtered ? ' (filtered)' : ''}
        </a>
        </div>
      </div>

      {!game.ok && (
        <div role="status" className="rounded-card border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
          <p className="font-semibold">Game founders are not showing</p>
          <p className="mt-1">{game.reason} Registrations are all here; game founders appear as soon as the game answers.</p>
        </div>
      )}

      <nav aria-label="Where founders come from" className="flex flex-wrap gap-2">
        {tabs.map((t) => {
          const active = filters.source === t.value
          return (
            <Link
              key={t.label}
              href={hrefWith(filters, { source: t.value })}
              aria-current={active ? 'true' : undefined}
              className={`inline-flex items-baseline gap-2 rounded-full border px-4 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-canvas ${
                active ? 'border-brand bg-brand text-brand-fg' : 'border-line-strong bg-surface text-ink-2 hover:border-ink-3 hover:text-ink'
              }`}
            >
              {t.label}
              <span className={`font-mono text-xs ${active ? 'text-white/80' : 'text-ink-3'}`}>{t.count}</span>
            </Link>
          )
        })}
      </nav>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="text-ink-3">Review</span>
        {reviewLinks.map((r) => {
          const active = filters.review === r.value
          return (
            <Link
              key={r.label}
              href={hrefWith(filters, { review: active ? undefined : r.value })}
              aria-current={active ? 'true' : undefined}
              className={`underline-offset-4 decoration-2 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                active ? 'text-ink font-semibold underline decoration-accent' : 'text-ink-2 hover:text-ink hover:underline decoration-line-strong'
              }`}
            >
              {r.label} <span className="font-mono text-ink-3">{r.count}</span>
            </Link>
          )
        })}
      </div>

      <form method="get" action="/founders" className="bg-surface border border-line rounded-card shadow-card p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(220px,2fr)_repeat(4,minmax(0,1fr))_auto] items-end">
        {filters.source && <input type="hidden" name="source" value={filters.source} />}
        {filters.review && <input type="hidden" name="review" value={filters.review} />}
        {filters.view && <input type="hidden" name="view" value={filters.view} />}
        <label className="flex flex-col gap-1 text-xs text-ink-2">
          Search
          <input
            type="search"
            name="q"
            defaultValue={filters.q ?? ''}
            placeholder="Name, phone, business, district"
            className="h-10 rounded-lg border border-line-strong bg-canvas px-3 text-sm text-ink placeholder:text-ink-3 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
        </label>
        <Select label="State" name="state" value={filters.state} options={states.map((s) => [s, s])} />
        <Select label="Track" name="track" value={filters.track} options={[['A', 'A · Shuruaat'], ['B', 'B · Udaan'], ['C', 'C · Vistaar'], ['none', 'No track yet']]} />
        <Select label="Game" name="game" value={filters.game} options={Object.entries(GAME_STATUS)} />
        <Select
          label="Sort"
          name="sort"
          value={filters.sort}
          placeholder="Newest first"
          options={[['oldest', 'Oldest first'], ['name', 'Name'], ['readiness', 'Game readiness']]}
        />
        <div className="flex gap-2">
          <button type="submit" className="h-10 rounded-full bg-brand px-5 text-sm font-semibold text-brand-fg hover:bg-brand/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2">
            Apply
          </button>
          {filtered && (
            <Link href={everyoneHref} className="h-10 inline-flex items-center rounded-full border border-line-strong px-4 text-sm text-ink-2 hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
              Clear
            </Link>
          )}
        </div>
      </form>

      <section aria-label="Founders" className="bg-surface border border-line rounded-card shadow-card overflow-hidden flex flex-col">
        {shown.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="font-semibold text-ink">No founders match these filters.</p>
            <p className="mt-1 text-sm text-ink-3">
              Try fewer filters, or <Link href={everyoneHref} className="text-accent underline underline-offset-4">see everyone</Link>.
            </p>
          </div>
        ) : (
          <>
            {/* phones: one card per founder, so the number is never squeezed */}
            <ul className="md:hidden divide-y divide-line">
              {shown.map((f, i) => (
                <li key={f.slug || `${f.name}-${i}`}>
                  {team ? <TeamCard f={f} /> : <FounderCard f={f} />}
                </li>
              ))}
            </ul>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                {team ? (
                  <thead>
                    <tr className="bg-surface-2 border-b border-line text-ink-3 text-xs font-semibold">
                      <th scope="col" className="py-3 px-4 min-w-[180px]">Name</th>
                      <th scope="col" className="py-3 px-3">Number</th>
                      <th scope="col" className="py-3 px-3">Email</th>
                      <th scope="col" className="py-3 px-3 min-w-[150px]">Business name</th>
                      <th scope="col" className="py-3 px-3 min-w-[140px]">Type of business</th>
                      <th scope="col" className="py-3 px-3" title="The first time they signed up: in the game or on the registration">Signed up</th>
                      <th scope="col" className="py-3 px-3">Stages completed</th>
                      <th scope="col" className="py-3 px-4">Place</th>
                    </tr>
                  </thead>
                ) : (
                <thead>
                  <tr className="bg-surface-2 border-b border-line text-ink-3 text-xs font-semibold">
                    <th scope="col" className="py-3 px-4 min-w-[200px]">Founder</th>
                    <th scope="col" className="py-3 px-3">From</th>
                    <th scope="col" className="py-3 px-3">Place</th>
                    <th scope="col" className="py-3 px-3 min-w-[160px]">Business</th>
                    <th scope="col" className="py-3 px-3 min-w-[150px]">Game</th>
                    <th scope="col" className="py-3 px-3">Registration</th>
                    <th scope="col" className="py-3 px-3" title="The game's recommendation when they played; else the registration's">Track</th>
                    <th scope="col" className="py-3 px-4">Review</th>
                  </tr>
                </thead>
                )}
                <tbody className="divide-y divide-line">
                  {shown.map((f, i) => (
                    team ? <TeamRow key={f.slug || `${f.name}-${i}`} f={f} /> : <FounderRow key={f.slug || `${f.name}-${i}`} f={f} />
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="mt-auto border-t border-line px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-3">
          <span className="font-mono">
            {rows.length === 0 ? 'None' : `${(page - 1) * PER_PAGE + 1}–${(page - 1) * PER_PAGE + shown.length}`} of{' '}
            <span className="text-ink">{rows.length}</span>
            {rows.length !== counts.all && <> (of {counts.all} founders)</>}
          </span>
          {totalPages > 1 && (
            <span className="flex items-center gap-2">
              {page > 1 && (
                <Link href={hrefWith(filters, { page: page - 1 })} className="rounded-full border border-line-strong px-3 py-1.5 text-ink-2 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                  Previous
                </Link>
              )}
              <span className="font-mono">
                Page {page} of {totalPages}
              </span>
              {page < totalPages && (
                <Link href={hrefWith(filters, { page: page + 1 })} className="rounded-full border border-line-strong px-3 py-1.5 text-ink-2 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                  Next
                </Link>
              )}
            </span>
          )}
        </div>
      </section>
    </div>
  )
}

function Select(props: { label: string; name: string; value?: string; options: Array<[string, string]>; placeholder?: string }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-ink-2">
      {props.label}
      <select
        name={props.name}
        defaultValue={props.value ?? ''}
        className="h-10 rounded-lg border border-line-strong bg-canvas px-2.5 text-sm text-ink focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
      >
        <option value="">{props.placeholder ?? 'Any'}</option>
        {props.options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  )
}

function FounderName({ f }: { f: Founder }) {
  return f.slug ? (
    <Link href={`/founders/${f.slug}`} className="font-semibold text-ink hover:text-accent transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
      {f.name}
    </Link>
  ) : (
    <span className="font-semibold text-ink">{f.name}</span>
  )
}

function GameCell({ f }: { f: Founder }) {
  const g = f.game
  if (!g) return <span className="text-ink-3">Not in the game</span>
  return (
    <>
      <span className="text-ink">{GAME_STATUS[g.gameStatusKey] ?? g.gameStatus}</span>
      <span className="block text-xs text-ink-3 font-mono">
        {g.phasesDone != null ? `${g.phasesDone} of ${g.phasesTotal} phases` : ''}
        {g.readiness != null ? ` · ready ${g.readiness}` : ''}
      </span>
    </>
  )
}

function FounderRow({ f }: { f: Founder }) {
  const g = f.game
  const r = f.registration
  return (
    <tr className="hover:bg-surface-2 transition-colors align-top">
      <td className="py-3 px-4">
        <FounderName f={f} />
        <span className="block text-xs text-ink-2 font-mono mt-0.5 whitespace-nowrap">{formatPhone(f.phone) || 'No phone'}</span>
        <span className="block text-[11px] text-ink-3 mt-0.5">since {showDate(f.firstSeenAt)}</span>
      </td>
      <td className="py-3 px-3">
        <SourceChips source={f.source} />
      </td>
      <td className="py-3 px-3 text-ink-2">
        {f.district || <span className="text-ink-3">—</span>}
        {f.state && <span className="block text-xs text-ink-3">{f.state}</span>}
      </td>
      <td className="py-3 px-3">
        {g?.businessName ? <span className="text-ink">{g.businessName}</span> : <span className="text-ink-3">—</span>}
        {g && (g.sector || g.stage) && <span className="block text-xs text-ink-3">{[g.sector, g.stage].filter(Boolean).join(' · ')}</span>}
      </td>
      <td className="py-3 px-3">
        <GameCell f={f} />
      </td>
      <td className="py-3 px-3">
        {r ? (
          <>
            <BandChip band={r.band} />
            <span className="block text-xs text-ink-3 mt-1">{r.persona}</span>
          </>
        ) : (
          <span className="text-ink-3">Not registered</span>
        )}
      </td>
      <td className="py-3 px-3">
        <TrackText track={f.track} />
        {g?.track && r?.track && g.track.track !== r.track && (
          <span className="block text-[11px] text-ink-3" title="The registration answers point to a different track">
            registration says {r.track}
          </span>
        )}
        {g?.track?.needsHuman && <span className="block text-[11px] text-indigo-700">a person should decide</span>}
      </td>
      <td className="py-3 px-4">
        <DecisionChip decision={f.review.decision} />
        {f.review.reviewedBy && f.review.decision && <span className="block text-[11px] text-ink-3 mt-1">{f.review.reviewedBy}</span>}
      </td>
    </tr>
  )
}

function FounderCard({ f }: { f: Founder }) {
  const g = f.game
  const r = f.registration
  return (
    <div className="px-4 py-4 flex flex-col gap-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <FounderName f={f} />
          <p className="text-sm text-ink-2 font-mono">{formatPhone(f.phone) || 'No phone'}</p>
        </div>
        <DecisionChip decision={f.review.decision} />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <SourceChips source={f.source} />
        {r && <BandChip band={r.band} />}
        {f.track && (
          <span className="text-ink-2">
            Track <TrackText track={f.track} />
          </span>
        )}
      </div>
      <p className="text-sm text-ink-2">
        {[g?.businessName, [f.district, f.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || <span className="text-ink-3">No business or place given</span>}
      </p>
      {g && (
        <p className="text-xs text-ink-3">
          {GAME_STATUS[g.gameStatusKey] ?? g.gameStatus}
          {g.phasesDone != null ? ` · ${g.phasesDone} of ${g.phasesTotal} phases` : ''}
        </p>
      )}
    </div>
  )
}

const Blank = () => <span className="text-ink-3">—</span>

/** The team view: only the eight things the team asked for. */
function TeamRow({ f }: { f: Founder }) {
  const g = f.game
  const stages = stagesDone(f)
  return (
    <tr className="hover:bg-surface-2 transition-colors align-top">
      <td className="py-3 px-4">
        <FounderName f={f} />
      </td>
      <td className="py-3 px-3 font-mono text-ink-2 whitespace-nowrap">{formatPhone(f.phone) || <Blank />}</td>
      <td className="py-3 px-3 text-ink-2 break-all">{f.email || <Blank />}</td>
      <td className="py-3 px-3 text-ink">{g?.businessName || <Blank />}</td>
      <td className="py-3 px-3 text-ink-2">{g?.businessType || <Blank />}</td>
      <td className="py-3 px-3 text-ink-2 whitespace-nowrap">{showDateTime(f.firstSeenAt) || <Blank />}</td>
      <td className="py-3 px-3 font-mono text-ink-2 whitespace-nowrap">{stages || <span className="text-ink-3 font-sans">{g ? 'Not started' : 'Not in the game'}</span>}</td>
      <td className="py-3 px-4 text-ink-2">
        {f.district || <Blank />}
        {f.state && <span className="block text-xs text-ink-3">{f.state}</span>}
      </td>
    </tr>
  )
}

function TeamCard({ f }: { f: Founder }) {
  const g = f.game
  const stages = stagesDone(f)
  const place = [f.district, f.state].filter(Boolean).join(', ')
  const facts: Array<[string, string]> = [
    ['Email', f.email],
    ['Business', [g?.businessName, g?.businessType].filter(Boolean).join(' · ')],
    ['Signed up', showDateTime(f.firstSeenAt)],
    ['Stages', stages ? `${stages} completed` : g ? 'Not started' : 'Not in the game'],
    ['Place', place],
  ]
  return (
    <div className="px-4 py-4 flex flex-col gap-2">
      <div>
        <FounderName f={f} />
        <p className="text-sm text-ink-2 font-mono">{formatPhone(f.phone) || 'No phone'}</p>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {facts.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-3">{k}</dt>
            <dd className="text-ink-2 min-w-0 break-words">{v || <Blank />}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
