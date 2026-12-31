import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BandChip } from '@/components/BandChip'
import ReviewerActionBar from '@/components/ReviewerActionBar'
import { DecisionChip, SourceChips, TRACK_NAME } from '@/components/founders/Chips'
import { prisma } from '@/lib/db'
import { fetchGameFounders, fetchGameRuns, type GameFounder, type GameRun } from '@/lib/game/client'
import { CANDIDATE_INCLUDE } from '@/lib/query'
import { toRegistration, type RegistrationRow } from '@/lib/founders/load'
import { formatPhone, phoneFromSlug, phoneKey } from '@/lib/founders/phone'
import { showDateTime } from '@/lib/founders/format'
import type { Decision } from '@/lib/founders/merge'

export const dynamic = 'force-dynamic'

const DECISIONS = new Set(['advance', 'hold', 'needs_info'])
const asDecision = (d: string | null | undefined) => (d && DECISIONS.has(d) ? (d as Decision) : null)

/** The registrations on this phone number, whichever way the founder typed it. */
async function registrationsFor(phone: string) {
  const ten = phone.replace(/\D/g, '').slice(-10)
  const contacts = await prisma.candidateContact.findMany({ where: { phone: { endsWith: ten } }, select: { candidateId: true, phone: true } })
  const ids = contacts.filter((c) => phoneKey(c.phone) === phone).map((c) => c.candidateId)
  if (ids.length === 0) return []
  return prisma.candidate.findMany({
    where: { id: { in: ids } },
    include: { ...CANDIDATE_INCLUDE, contact: { select: { phone: true, email: true } } },
    orderBy: { createdAt: 'asc' },
  })
}

export default async function FounderPage(props: { params: Promise<{ slug: string }> }) {
  const { slug } = await props.params

  let phone: string | null = null
  let candidates: Awaited<ReturnType<typeof registrationsFor>> = []
  if (slug.startsWith('c-')) {
    const c = await prisma.candidate.findUnique({
      where: { id: slug.slice(2) },
      include: { ...CANDIDATE_INCLUDE, contact: { select: { phone: true, email: true } } },
    })
    if (c) candidates = [c]
    phone = phoneKey(c?.contact?.phone)
  } else {
    phone = phoneFromSlug(slug)
    if (!phone) notFound()
    candidates = await registrationsFor(phone)
  }

  const [gameList, runs, gameReview] = await Promise.all([
    phone ? fetchGameFounders() : null,
    phone ? fetchGameRuns(phone) : null,
    phone ? prisma.founderReview.findUnique({ where: { phone } }) : null,
  ])
  const game: GameFounder | null = gameList?.ok ? gameList.data.founders.find((g) => phoneKey(g.phone) === phone) ?? null : null
  const gameUnreachable = gameList && !gameList.ok ? gameList.reason : null
  const regs = (candidates as unknown as RegistrationRow[]).map(toRegistration)
  const reg = regs[0] ?? null
  const asm = (candidates[0]?.assessments[0] ?? null) as (RegistrationRow['assessments'][number] & { reviewerNote: string | null }) | null

  if (!reg && !game && !gameUnreachable) notFound()

  const name = reg?.name?.trim() || game?.name?.trim() || 'Unnamed founder'
  const email = reg?.email || game?.email || ''
  const place = [reg?.district || game?.district, reg?.state && reg.state !== 'Unknown' ? reg.state : game?.state].filter(Boolean).join(', ')
  const source = reg && game ? 'both' : game ? 'game' : 'registration'
  const decision = reg ? asDecision(reg.decision) : asDecision(gameReview?.decision)
  const bestRun: GameRun | null = runs?.ok ? runs.data.find((r) => r.id === game?.runId) ?? runs.data[0] ?? null : null

  return (
    <div className="min-h-screen text-ink px-4 py-6 md:px-10 md:py-10 flex flex-col gap-6">
      <Link href="/founders" className="self-start text-sm text-ink-2 hover:text-ink inline-flex items-center gap-1.5 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
        <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="15 18 9 12 15 6" />
        </svg>
        All founders
      </Link>

      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-3xl md:text-4xl font-semibold leading-tight text-balance">{name}</h1>
          <SourceChips source={source} />
          <DecisionChip decision={decision} />
        </div>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">
          {phone && (
            <a href={`tel:${phone}`} className="font-mono hover:text-ink underline-offset-4 hover:underline">
              {formatPhone(phone)}
            </a>
          )}
          {game?.phoneVerified && <span className="text-emerald-800">WhatsApp confirmed</span>}
          {email && (
            <a href={`mailto:${email}`} className="hover:text-ink underline-offset-4 hover:underline break-all">
              {email}
            </a>
          )}
          {place && <span>{place}</span>}
        </p>
        {regs.length > 1 && (
          <p className="text-sm text-amber-800">This number registered {regs.length} times. The first registration is shown; the others are on the Candidates page.</p>
        )}
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] items-start">
        <div className="flex flex-col gap-6 min-w-0">
          <Panel title="In the game">
            {gameUnreachable && !game ? (
              <p className="text-sm text-amber-900">{gameUnreachable}</p>
            ) : !game ? (
              <p className="text-sm text-ink-3">This number has not joined the Runway 36 game.</p>
            ) : (
              <div className="flex flex-col gap-5">
                <Facts
                  items={[
                    ['Business', game.businessName || '—'],
                    ['Type', game.businessType || '—'],
                    ['Sector', game.sector || '—'],
                    ['Stage', game.stage || '—'],
                    ['Status', game.gameStatusKey === 'none' ? 'No game started' : game.gameStatus],
                    ['Phases', game.phasesDone != null ? `${game.phasesDone} of ${game.phasesTotal}` : '—'],
                    ['Readiness', game.readiness != null ? String(game.readiness) : '—'],
                    ['Games played', String(game.gamesPlayed)],
                    ['Joined', showDateTime(game.signedUpAt)],
                    ['Last played', showDateTime(game.lastActiveAt) || '—'],
                  ]}
                />
                {game.track && (
                  <div className="rounded-xl border border-brand/15 bg-brand-soft/60 p-4">
                    <p className="text-xs font-semibold text-ink-2">The game recommends</p>
                    <p className="mt-1 font-display text-xl font-semibold">
                      Track {game.track.track} · {TRACK_NAME[game.track.track]}
                      {game.track.lane ? <span className="text-ink-2 font-sans text-base font-normal"> · lane {game.track.lane}</span> : null}
                    </p>
                    <p className="mt-1 text-sm text-ink-2">Start with {game.track.startModule}</p>
                    <p className="mt-1 text-xs text-ink-3">
                      {Math.round(game.track.confidence * 100)}% sure
                      {game.track.needsHuman ? ' · close call, a person should decide' : ''}
                      {reg?.track && reg.track !== game.track.track ? ` · the registration answers point to track ${reg.track}` : ''}
                    </p>
                  </div>
                )}
                {runs && !runs.ok && <p className="text-sm text-amber-900">Their answers could not be read: {runs.reason}</p>}
                {bestRun && <RunDetail run={bestRun} />}
              </div>
            )}
          </Panel>

          <Panel
            title="Registration"
            action={
              reg ? (
                <Link href={`/candidates/${reg.candidateId}`} className="text-sm font-semibold text-accent hover:text-accent-hover underline-offset-4 hover:underline rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                  Full assessment
                </Link>
              ) : null
            }
          >
            {!reg ? (
              <p className="text-sm text-ink-3">This number has no ShuruKar registration, so Laya has not scored them.</p>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-2">
                  <BandChip band={reg.band} />
                  {reg.track && (
                    <span className="text-sm text-ink-2">
                      Registration points to track <span className="font-semibold text-ink">{reg.track}</span> · {TRACK_NAME[reg.track]} ({Math.round(reg.trackConfidence * 100)}%)
                    </span>
                  )}
                </div>
                <Facts
                  items={[
                    ['Who they are', reg.persona],
                    ['Stage', reg.declaredStage],
                    ['District', reg.district || '—'],
                    ['Block', reg.block || '—'],
                    ['State', reg.state],
                    ['Added', showDateTime(reg.createdAt)],
                  ]}
                />
              </div>
            )}
          </Panel>
        </div>

        <div className="lg:sticky lg:top-6">
          {phone || reg ? (
            <ReviewerActionBar
              candidateId={reg?.candidateId}
              phone={reg ? undefined : phone ?? undefined}
              currentDecision={decision}
              currentNote={reg ? asm?.reviewerNote ?? null : gameReview?.note ?? null}
              reviewedBy={reg ? reg.reviewedBy : gameReview?.reviewedBy ?? null}
              reviewedAt={showDateTime(reg ? reg.reviewedAt : gameReview?.reviewedAt?.toISOString()) || null}
            />
          ) : null}
        </div>
      </div>
    </div>
  )
}

function Panel(props: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="bg-surface border border-line rounded-card shadow-card p-5 md:p-6">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h2 className="font-display text-xl font-semibold">{props.title}</h2>
        {props.action}
      </div>
      {props.children}
    </section>
  )
}

function Facts({ items }: { items: Array<[string, string]> }) {
  return (
    <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3 text-sm">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-ink-3">{k}</dt>
          <dd className="text-ink break-words">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

const LEVEL = ['Not yet', 'Starting', 'Good', 'Strong']

function RunDetail({ run }: { run: GameRun }) {
  const answers = run.answers.filter((a) => a.answer.trim() !== '')
  const notes = run.insights?.reviewer
  const hasNotes = !!(notes && (notes.market || notes.pressure || notes.interviewQuestions?.length))
  if (!hasNotes && answers.length === 0 && run.writing.length === 0) return null
  return (
    <div className="flex flex-col gap-5 border-t border-line pt-5">
      {hasNotes && notes && (
        <div className="flex flex-col gap-3 text-sm">
          <h3 className="font-semibold text-ink">The game&apos;s notes for reviewers</h3>
          {notes.market && <p className="text-ink-2 max-w-[70ch]"><span className="font-semibold text-ink">Market. </span>{notes.market}</p>}
          {notes.pressure && <p className="text-ink-2 max-w-[70ch]"><span className="font-semibold text-ink">Under pressure. </span>{notes.pressure}</p>}
          {notes.interviewQuestions && notes.interviewQuestions.length > 0 && (
            <div>
              <p className="font-semibold text-ink">Ask them</p>
              <ul className="mt-1 list-disc pl-5 text-ink-2 space-y-1 max-w-[70ch]">
                {notes.interviewQuestions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {answers.length > 0 && (
        <details className="group" open={answers.length <= 8}>
          <summary className="cursor-pointer list-none text-sm font-semibold text-ink inline-flex items-center gap-1.5 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
            <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="transition-transform group-open:rotate-90 motion-reduce:transition-none">
              <polyline points="9 18 15 12 9 6" />
            </svg>
            What they told the game ({answers.length})
          </summary>
          <dl className="mt-3 flex flex-col gap-3 text-sm">
            {answers.map((a, i) => (
              <div key={`${a.question}-${i}`}>
                <dt className="text-xs text-ink-3">{a.question}</dt>
                <dd className="text-ink max-w-[70ch] whitespace-pre-line">{a.answer}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      {run.writing.length > 0 && (
        <div className="text-sm">
          <h3 className="font-semibold text-ink">Written answers</h3>
          <ul className="mt-2 flex flex-col gap-2">
            {run.writing.map((w, i) => (
              <li key={`${w.question}-${i}`} className="flex flex-col">
                <span className="text-ink-2">{w.question}</span>
                <span className="text-xs text-ink-3">{LEVEL[w.level] ?? `Level ${w.level}`}{w.feedback ? ` · ${w.feedback}` : ''}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
