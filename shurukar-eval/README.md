# ShuruKar evaluation layer

Turns collected founder answers into a reviewable assessment, and the screen a
reviewer works in.

```
raw answers  →  dossier  →  Laya  →  assessment  →  results screen
 (CSV/JSON)    (compact,    (typed    (bands,       (list + filters
               identity-    answers)  flags)         + drill-down)
               stripped)
```

Stage 3 is the only stage that calls a model, and the only one allowed to be
slow or to fail.

## Running it

```bash
npm install
cp .env.example .env          # DATABASE_URL at minimum
npm run db:push

npm run ingest -- test/candidates.json
npm run score                 # works with or without LAYA_API_KEY
npm run dev                   # http://localhost:3000/candidates
```

With `LAYA_API_KEY` unset the pipeline still runs end to end and every candidate
lands `unscored`. That is the correct, visible state — not a failure.

```bash
npm run acceptance            # the spec's acceptance suite, on a scratch database
npm run typecheck
npm run build
```

### Exercising the scored path locally

`test/stubLaya.ts` is a **test harness**, not a scorer and never a fallback. It
serves the Laya routes so the scored code path, the band arithmetic and the
reviewer screen can be exercised without a key. It says nothing about whether
Laya would return those labels.

```bash
npm run stub:laya
LAYA_API_KEY=test LAYA_BASE_URL=http://localhost:4555 npm run score
LAYA_API_KEY=test LAYA_BASE_URL=http://localhost:4555 npm run acceptance
```

## The ShuruKar registration export

The live form's CSV (`Q1. <Hindi> · <English>` headers) maps through the same
field map: headers are keyed on their English half, so a renumbered question
still maps. The form branches on Q12 — idea founders answer Q13-18, built
Q19-27, in-market Q28-36 — and the branch columns that share a field never
overwrite an answered one with an empty one.

| Form | Field | Note |
|---|---|---|
| Q1 state, Q3 PIN | `state`, `pin_code` | PIN stands in for block, which the form does not ask |
| Q4 | `persona` | slugged: student, micro_entrepreneur, professional, family_business, prior_founder, homemaker |
| Q12 | `declared_stage` | picks question set A / B / C |
| Q13 / Q19 / Q28 "what would help" | `constraint` | |
| Q18 "what would help bring this idea to market" | `market_need` | a need, not a channel — kept out of `route_to_market` |
| Q27 / Q36 "help reach customers" | `access_route` | channel options |
| Q35 competitors | `alternatives_today` | |
| Q20 / Q29 photos, Q38 deck | `media_links`, `pitch_document` | stored, never sent — Laya reads text only |
| Phone, email | — | stored apart in `CandidateContact` (E.164, lower-case); never in a dossier or sent to Laya. Read only by the platform export |

Option answers keep only their English half (the form's own label). Language
is read off the founder's free text, since the form records none.

```bash
npm run ingest -- path/to/shurukar-registrations.csv --exclude-state KARNATAKA
npm run score:batches -- --batch 10        # resumable; re-run to continue
```

`score:batches` persists every batch before starting the next, logs to
`scoring-log.jsonl`, and stops on a rejected key or two dead batches in a row.
Re-running it scores only what is still pending: never assessed, assessed under
an older question set, or a run that never reached Laya. A run Laya answered
but could not band is not retried — another run returns the same answer.

## Going live

1. **Score locally, then move the database** — no second pass through Laya:

   ```bash
   npm run snapshot:export -- snapshots/cohort.json      # gitignored: holds names and answers
   docker compose up -d
   docker compose cp snapshots/cohort.json app:/app/cohort.json
   docker compose exec app node dist/scripts/importSnapshot.js cohort.json
   ```

2. **Set `AUTH_USERNAME`, `AUTH_PASSWORD` and `AUTH_SECRET`.** Every page shows
   founders' names and answers and the export hands out the cohort, so
   reviewers sign in at `/login` (a signed, http-only session cookie, seven
   days). A production server with any of the three unset refuses every
   request rather than opening up; only `next dev` runs open without them.
   `/api/health` stays open for the healthcheck.

### On Vercel with Neon

The cohort lives in Neon Postgres, loaded from the snapshot with no second pass
through Laya:

```bash
# once: create the tables and load the scored cohort (direct, non-pooled URL)
DATABASE_URL="$DATABASE_URL_UNPOOLED" npx prisma db push
DATABASE_URL="$DATABASE_URL_UNPOOLED" npm run snapshot:import -- snapshots/cohort.json
```

In the Vercel project: **Root Directory** `shurukar-eval`, and these environment
variables — `DATABASE_URL` (Neon *pooled* URL), `AUTH_USERNAME`, `AUTH_PASSWORD`,
`AUTH_SECRET`, plus `LAYA_API_KEY` / `LAYA_BASE_URL` only if anyone should be
able to re-score from the page. `prebuild` sets the Prisma provider from
`DATABASE_URL` and generates the client, so no build settings change.

## Deploying with Docker

```bash
cp .env.docker.example .env      # set POSTGRES_PASSWORD at minimum
docker compose build
docker compose up -d
```

The app comes up on `http://localhost:3000/candidates` with Postgres beside it.
The entrypoint syncs the schema on start (`RUN_DB_PUSH=0` to skip it).

Load and score a cohort inside the container:

```bash
docker compose exec app node dist/scripts/ingest.js test/candidates.json
docker compose exec app node dist/scripts/runPipeline.js
```

Point `ingest.js` at your own export instead of the fixture — mount it, or copy
it in with `docker compose cp`. Any column the field map does not know stops the
import and is named; add it to `src/lib/ingest/fieldMap.ts` rather than letting
it be dropped.

### Secrets

Put them in `.env` beside `docker-compose.yml`; compose reads it automatically
and `.gitignore` already excludes it.

| Variable | |
|---|---|
| `POSTGRES_PASSWORD` | required; compose fails loudly without it |
| `AUTH_USERNAME`, `AUTH_PASSWORD`, `AUTH_SECRET` | required in production — see Going live |
| `LAYA_API_KEY` | your AutoExtract key (`bpl_...`). Server-side only — it is never sent to client code. **Leaving it empty is supported**: the pipeline runs end to end and every candidate lands `unscored`, visible in the UI and still in the human queue. |
| `LAYA_BASE_URL` | defaults to `https://autoextract.theboringpeople.in/api/laya` |
| `EXPORT_API_KEY` | optional. Opens the platform export (below) for ShuruKar. 16+ characters (`openssl rand -hex 32`); empty keeps it closed. ShuruKar holds the same value as `SURU_EXPORT_KEY`. |

## Platform export

`GET /api/export/candidates`, header `x-export-key: <EXPORT_API_KEY>`. For the
ShuruKar platform's onboarding prefill and track recommendation.

| Parameter | |
|---|---|
| `since` | ISO 8601. Records changed after it. Default: all |
| `cursor` | The `next` of the previous page. Takes the place of `since` |
| `limit` | 1-500, default 500 |

Returns `{ candidates, next, nextSince }`, oldest change first. Follow `next`
until it is null, then store `nextSince` as the next run's `since`.

- Only registrations with `consentAt` set are exported. The ShuruKar form has
  no consent question; the programme's rule (2026-12-30) is that a submitted
  form is the founder's consent. The importer (`src/lib/ingest/consent.ts`)
  takes, in order: a `consent` / `consent_at` column with a date; else, when
  the form's Status (or Stage) is "Submitted", its `Submitted at` time, its
  `Started at` time, or the import time. A form that was not submitted is not
  exported. A re-import without consent never clears a stored one. To set
  consent for an existing cohort, re-run `npm run ingest` on the original
  registration export.
- A record's `updated_at` moves on re-ingest, a new assessment and a reviewer
  decision. Its `id` never changes.
- Each record: `id`, `external_id`, `updated_at`, `consent_at`, `language`,
  `contact` (`name`, `phone`, `email`, `phone_verified_at`, `email_verified_at`),
  `answers` (every field id but `name`, null when unanswered), `assessment`
  (`scenario`, `band`, `labels`, `flags`, `needs_human`, `explanation`,
  `scored_at`, `distiller_version`, `question_set_version`, or null) and
  `review` (`decision`, `reviewed_at`, or null). No reviewer notes, dossiers,
  prompts or scores beyond these.
- 30 requests a minute per address; 10 wrong keys in 15 minutes locks the
  address out. Wrong or missing key: 401.

Phone and email are stored only for registrations ingested since contacts were
kept. To fill them for an existing cohort, re-run `npm run ingest` on the
original registration CSV: it upserts by registration id and leaves the
assessments alone.

## All founders (the game and the registration together)

`/founders` is the team's one list: everyone who joined the Runway 36 game and
everyone in the ShuruKar registration, matched by phone number. It is the page
reviewers land on after signing in.

- **Live, not copied.** Game founders are read from the game on every page load
  (`GET /api/runway36/reviewer/founders.json` on the game, with its reviewer
  code). Nothing from the game is stored here. If the game can't be reached the
  page says why and still shows every registration.
- **One row per person.** Phone numbers are read the same way on both sides
  (10 digits, a leading 0 or 91, spaces and dashes all match `+91XXXXXXXXXX`).
  Source tabs: In both, Game only, Registration only.
- **Track.** The game's recommendation when they played (it saw how they
  played); otherwise the registration's. When the two disagree the row says so.
- **Reviewing.** Advance, Hold and Needs info, with a note and the reviewer's
  name (remembered per browser). A founder with a registration keeps the
  decision on their assessment, as before, so the platform export reads it. A
  game-only founder's decision is kept by phone number in `FounderReview`.
- **Founder page** (`/founders/<phone digits>`): the game half (business,
  progress, readiness, track, what they told the game, the game's notes for
  reviewers), the registration half with a link to the full assessment, and
  the decision bar.
- **CSV.** "Download CSV" exports the list with the filters on screen
  (`/api/founders/export`, signed-in reviewers only).

Set on the server (Vercel: Project → Settings → Environment Variables):

```
GAME_API_URL=https://runway36.inunity934.tech
GAME_REVIEWER_KEY=<the game's REVIEWER_KEY>
```

The game needs the release with `founders.json` (Runway 36, December 2026).
The `FounderReview` table is created by `npm run db:push`.

## Track recommendations

The candidates page shows, for the current filters, how many founders the
programme's recommender puts in Track A (Shuruaat), B (Udaan, with a suggested
entry lane 1–3) and C (Vistaar), and how many need a person. Each tile filters
the list; "Download track CSV" exports the same rows
(`/api/export?…&view=tracks`, reviewer sign-in). The rules are those of the
evaluation and track recommendation spec, in `src/lib/recommend/track.ts` and
tested in `test/trackRecommendation.test.ts`. It combines the registration answers (stage, paying customers, team) with the
scenario Laya scored. The Runway 36 game makes its own recommendation on the
game's side.

Track C needs proof of revenue, which the registration does not ask for, so no
one is put in C from the registration alone.
| `OPENROUTER_API_KEY` | read by nothing yet — see below |

### Notes on the image

- One schema serves both engines: `scripts/setDbProvider.mjs` writes the
  provider line from `DATABASE_URL`, so local work and the acceptance suite stay
  on SQLite while the container runs Postgres.
- The CLI scripts are bundled to plain JS at build time, because the runtime
  image carries no TypeScript toolchain.
- Prisma generates a musl engine alongside the native one, which is what the
  Alpine runtime needs.
- Schema sync on start uses `db push`. For a cohort you care about, generate
  real migrations against Postgres first and switch the entrypoint to
  `migrate deploy`.

## Stage 0 — extraction (not built)

Laya reads text only: no vision, no PDF parsing, no audio. Anything submitted as
a photo, a voice note, a video or a PDF has to become text *before* ingest.
That layer does not exist yet, and `OPENROUTER_API_KEY` is carried through the
container for it.

Two rules it has to be built under, when it is:

- **Transcription, not summarization.** It may OCR and transcribe verbatim. The
  moment it paraphrases, rates or condenses a founder's answer, it has moved the
  distiller's "never editorialise" problem upstream where nothing catches it,
  and the score starts measuring the extractor's opinion.
- **Never on the scoring path.** Extracted text is evidence like any other
  answer, marked with its own provenance so a reviewer can see the founder did
  not type it. A failed extraction leaves the field absent — which lowers
  confidence and routes to a human — rather than guessing.

It must never be wired to scoring or used as a fallback when Laya is down. An
LLM standing in for Laya silently changes what a band means, with nothing in the
UI showing it.

## The constraints this is built from

| | Where it lives |
|---|---|
| Laya reads text only, 512 tokens per question | `src/lib/distil/buildDossier.ts` — 400-token budget, decisive fields first, five protected from truncation |
| Laya generates nothing; every answer is a typed label | `src/lib/assemble/labels.ts` — all meaning is in code; the reviewer-facing explanation is assembled from labels |
| Probabilities are uncalibrated — band and rank, never a percentage | `src/lib/assemble/labels.ts` bands; `src/lib/query.ts` within-band rank. Nothing auto-rejects. |
| Laya is never a hard dependency | `src/lib/laya/client.ts` never throws. Any non-200, timeout or network error → null → `unscored`, still in the human queue. No LLM fallback on 401. |
| Identity never reaches the model | `src/lib/distil/identity.ts` — name, gender, age, caste/community, photographs, institution *brands*. Role and duration stay. |
| The dossier is immutable and versioned | `buildDossier` only ever appends. An unchanged rebuild reuses its row; it never rewrites one. |
| Scores from different question-set versions are never compared | `questionSetVersion` is a content hash of `test/question-sets.json`, recorded on every run and on every assessment. Ranking groups by it. |
| Missing evidence is not bad evidence | `unclear` / `not_asked` / `unverifiable` are excluded from a fit, lower confidence and route to a human. They never cap a band. |

## Stages

**1 — Ingest** (`src/lib/ingest/`). Column headers are not stable: the
Hindi-first form ships Hindi sentences as headers. `fieldMap.ts` maps every
known header to a stable `fieldId` and `assertAllMapped()` throws listing
anything it has not seen, before a single row is written. A silently dropped
column looks exactly like a founder who did not answer.

The SEED Bank record (aspiration, block, registration status, constraint) is
written here, not in the pipeline, so a founder who answered through the router
and stopped still has a complete record.

**2 — Distil** (`src/lib/distil/`). Orders fields by decisiveness per scenario,
strips identity, marks provenance (`VERIFIED <date>:` for a dated external
figure, `CLAIMED:` for the founder's own number), and holds a 400-token budget
by dropping the least decisive fields first. It records what was said; it never
rates, ranks or softens anything.

**3 — Score** (`src/lib/laya/client.ts`). Single and batch (≤64 states per
call), health and whoami. Honours `Retry-After` on 429, backs off on 503 —
expect a few minutes of that after any deployment. Non-English routes to
`convaiinnovations/laya-multilingual`.

**4 — Assemble** (`src/lib/assemble/`). Deterministic arithmetic, no second
model call. Floors rather than averages: below a fit's floor the whole
assessment is capped and the reason named in `cappedBy`. Fit weights differ per
scenario. `constraint_type` is weighted near zero and surfaced prominently
instead — asking for help is not a weakness.

**5 — Results** (`src/app/candidates/`). List and detail. The list and the CSV
export parse the same URL through the same `parseFilters`/`buildCandidateWhere`
in `src/lib/query.ts`, so an export can never disagree with the view it was
taken from. `j`/`k` move between candidates; `a`/`h`/`i` decide; `n` writes a
note. There is no single headline number anywhere.

`reviewerDecision` and `reviewerNote` are the calibration set. Thresholds come
from comparing them against the model's bands — label the 12 fixtures by hand,
run them, and compare. Where Laya disagrees with your reading, the usual cause
is a label that overlaps another or a question asking two things at once:
rewrite it in `test/question-sets.json` and re-run.

## What this deliberately does not do

No auto-reject, no pass/fail, no single score shown to anyone. No LLM fallback
when Laya is down. No editing of a stored dossier. No scoring of
`constraint_type`. No founder-facing view — every label here is worded for an
internal reader.
