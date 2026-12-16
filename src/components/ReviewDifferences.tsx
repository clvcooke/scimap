import type { ReactNode } from 'react'
import { ReviewGrantDiff } from '@/components/ReviewGrantDiff'
import { cn } from '@/lib/utils'
import {
  agencyLabel,
  agencyReviews,
  agencyStateLabel,
  agencyStateSentence,
  columnChangeText,
  comparedWeeks,
  fieldChangeText,
  formatAggregate,
  formatIsoDate,
  formatSignedPercent,
  largestChange,
  measureLabel,
  referenceLabel,
  requiredCheckText,
  unnamedColumnText,
  type AgencyReview,
  type AgencyState,
  type CandidateContext,
  type ReviewChange,
  type ReviewLoad,
  type ReviewSummary,
  type SourceFileNotice,
} from '@/lib/review-summary'

const STATE_STYLES: Record<AgencyState, string> = {
  changed: 'border-amber-300 bg-amber-50 text-amber-900',
  'no-significant-change': 'border-emerald-300 bg-emerald-50 text-emerald-900',
  incomplete: 'border-orange-300 bg-orange-50 text-orange-900',
  'not-compared': 'border-gray-300 bg-gray-100 text-gray-800',
}

function StateBadge({ review }: { review: AgencyReview }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold',
        STATE_STYLES[review.state],
      )}
    >
      {agencyStateLabel(review)}
    </span>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-gray-900">{children}</dd>
    </div>
  )
}

function CandidateReference({
  releaseId,
  summary,
  candidate,
  reviews,
}: {
  releaseId: string
  summary: ReviewSummary
  candidate: CandidateContext
  reviews: AgencyReview[]
}) {
  const weeks = comparedWeeks(reviews)
  return (
    <div className="mt-6 grid gap-4 md:grid-cols-2">
      <section
        aria-labelledby="candidate-heading"
        className="rounded-lg border border-gray-200 bg-white p-4"
      >
        <h2 id="candidate-heading" className="text-base font-semibold text-brand-blue">
          Candidate
        </h2>
        <dl className="mt-3 space-y-3">
          <Fact label="Release">
            <span className="font-mono text-xs break-all">{releaseId}</span>
          </Fact>
          <Fact label="Data cutoff">
            {candidate.asOf ? formatIsoDate(candidate.asOf) : 'Not included'}
          </Fact>
          {candidate.reportingWeek && (
            <Fact label="Latest reporting week">{formatIsoDate(candidate.reportingWeek)}</Fact>
          )}
        </dl>
      </section>
      <section
        aria-labelledby="reference-heading"
        className="rounded-lg border border-gray-200 bg-white p-4"
      >
        <h2 id="reference-heading" className="text-base font-semibold text-brand-blue">
          Reference
        </h2>
        <dl className="mt-3 space-y-3">
          <Fact label="Compared with">{referenceLabel(summary)}</Fact>
          <Fact label="Totals compared at">
            {weeks.length === 0
              ? 'No agency was compared'
              : weeks.length === 1
                ? `Week of ${formatIsoDate(weeks[0])}`
                : 'Different weeks for each agency (shown below)'}
          </Fact>
          <Fact label="Approval">This page does not confirm that the reference was approved.</Fact>
        </dl>
      </section>
    </div>
  )
}

function AtAGlance({ reviews }: { reviews: AgencyReview[] }) {
  return (
    <section aria-labelledby="glance-heading" className="mt-8">
      <h2 id="glance-heading" className="text-xl font-semibold text-brand-blue">
        At a glance
      </h2>
      <ul className="mt-3 space-y-2">
        {reviews.map((review) => {
          const largest = largestChange(review)
          return (
            <li key={review.agency} className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="w-10 font-semibold text-gray-900">{agencyLabel(review.agency)}</span>
              <StateBadge review={review} />
              {largest && (
                <span className="text-sm text-gray-700">
                  Largest: {measureLabel(largest.measure)} {formatSignedPercent(largest.change)}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function hasTotals(change: ReviewChange): boolean {
  return change.previous !== undefined && change.current !== undefined
}

function ChangeItem({ change, showTotals }: { change: ReviewChange; showTotals: boolean }) {
  return (
    <li className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 border-b border-gray-100 py-2 last:border-b-0 sm:grid-cols-[minmax(0,14rem)_5rem_1fr]">
      <span className="text-sm text-gray-900 first-letter:uppercase">
        {measureLabel(change.measure)}
      </span>
      <span className="text-right text-sm font-semibold tabular-nums text-gray-900 sm:text-left">
        {formatSignedPercent(change.change)}
      </span>
      {showTotals && (
        <span className="col-span-2 text-xs text-gray-600 tabular-nums sm:col-span-1 sm:text-sm">
          {hasTotals(change)
            ? `Reference ${formatAggregate(change.measure, change.previous!)} → candidate ${formatAggregate(change.measure, change.current!)}`
            : 'Totals not included'}
        </span>
      )}
    </li>
  )
}

function SourceNotes({
  file,
  recorded,
}: {
  file: SourceFileNotice | undefined
  recorded: boolean
}) {
  if (!recorded || !file) {
    return (
      <p className="text-sm text-gray-700">
        {recorded
          ? 'This source file was not included in the source checks.'
          : 'Source-file checks were not included in this summary.'}
      </p>
    )
  }
  const unnamed = unnamedColumnText(file)
  return (
    <ul className="space-y-1.5 text-sm text-gray-800">
      <li className={cn(file.requiredCheck === 'failed' && 'font-semibold text-red-800')}>
        {requiredCheckText(file)}
      </li>
      <li>{columnChangeText(file)}</li>
      {file.fields.map((field) => (
        <li key={field.name} className="pl-3">
          <code className="rounded bg-gray-100 px-1 py-0.5 text-xs text-gray-900">
            {field.name}
          </code>{' '}
          {fieldChangeText(field)}
        </li>
      ))}
      {unnamed && <li className="pl-3 text-gray-700">{unnamed}</li>}
    </ul>
  )
}

function AgencySection({
  review,
  showWeek,
  sourceChecksRecorded,
}: {
  review: AgencyReview
  showWeek: boolean
  sourceChecksRecorded: boolean
}) {
  const headingId = `agency-${review.agency}-heading`
  return (
    <section
      aria-labelledby={headingId}
      className="rounded-lg border border-gray-200 bg-white p-4 md:p-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={headingId} className="text-lg font-semibold text-gray-900">
          {agencyLabel(review.agency)}
        </h3>
        <StateBadge review={review} />
      </div>
      {showWeek && review.week && (
        <p className="mt-1 text-sm text-gray-600">
          Compared at the week of {formatIsoDate(review.week)}
        </p>
      )}
      <h4 className="mt-4 text-sm font-semibold text-gray-700">Totals</h4>
      <p className="mt-1 text-sm text-gray-800">{agencyStateSentence(review)}</p>
      {review.changes.length > 0 && (
        <ul
          className="mt-2"
          aria-label={`${agencyLabel(review.agency)} totals that changed by more than 0.1%`}
        >
          {review.changes.map((change) => (
            <ChangeItem
              key={change.measure}
              change={change}
              showTotals={review.changes.some(hasTotals)}
            />
          ))}
        </ul>
      )}
      {review.changes.length > 0 && !review.changes.some(hasTotals) && (
        <p className="mt-1 text-xs text-gray-600">
          Reference and candidate totals were not included, only the change.
        </p>
      )}
      <h4 className="mt-4 text-sm font-semibold text-gray-700">Source file</h4>
      <div className="mt-1">
        <SourceNotes file={review.source} recorded={sourceChecksRecorded} />
      </div>
    </section>
  )
}

function SummaryBody({
  releaseId,
  summary,
  candidate,
}: {
  releaseId: string
  summary: ReviewSummary
  candidate: CandidateContext
}) {
  const reviews = agencyReviews(summary)
  const showWeek = comparedWeeks(reviews).length > 1
  return (
    <>
      <CandidateReference
        releaseId={releaseId}
        summary={summary}
        candidate={candidate}
        reviews={reviews}
      />
      <AtAGlance reviews={reviews} />
      <section aria-labelledby="by-agency-heading" className="mt-8">
        <h2 id="by-agency-heading" className="text-xl font-semibold text-brand-blue">
          By agency
        </h2>
        <p className="mt-2 text-sm text-gray-600">
          Each change compares the candidate&apos;s nationwide total with the reference total. A
          negative change means the candidate total is lower. A source-file note is not a failed
          run.
        </p>
        <div className="mt-4 space-y-4">
          {reviews.map((review) => (
            <AgencySection
              key={review.agency}
              review={review}
              showWeek={showWeek}
              sourceChecksRecorded={summary.sourceChecksRecorded}
            />
          ))}
        </div>
      </section>
    </>
  )
}

export function ReviewDifferences({ model }: { model: ReviewLoad | { state: 'loading' } }) {
  return (
    <div className="w-full flex-1 bg-neutral-50 px-4 py-8 md:px-6 md:py-10">
      <article className="mx-auto w-full max-w-4xl">
        <h1 className="text-2xl font-bold text-brand-blue md:text-3xl">Review differences</h1>
        <p className="mt-3 text-base leading-7 text-gray-700">
          Review changes to NIH and NSF grant terminations. This page does not approve or select a
          release.
        </p>
        {'grantDiff' in model && model.grantDiff?.state === 'ready' && (
          <ReviewGrantDiff key={model.releaseId} diff={model.grantDiff.diff} />
        )}
        {'grantDiff' in model && model.grantDiff?.state === 'unreadable' && (
          <p className="mt-6 text-sm text-gray-800">
            The grant-level comparison for {model.releaseId} could not be read. This does not mean
            there were no changes.
          </p>
        )}
        {model.state === 'ready' && !model.grantDiff && (
          <p className="mt-6 text-sm text-gray-800">
            This release only includes the older comparison summary, not grant counts or changes by
            grant ID.
          </p>
        )}
        <>
          {model.state === 'loading' && (
            <p className="mt-6 text-base text-gray-700">Loading the comparison summary.</p>
          )}
          {model.state === 'invalid' && (
            <p className="mt-6 text-base leading-7 text-gray-800">
              That release identifier is not valid.
            </p>
          )}
          {model.state === 'not-found' && (
            <p className="mt-6 text-base leading-7 text-gray-800">
              No published release was found for that identifier.
            </p>
          )}
          {model.state === 'error' && (
            <p className="mt-6 text-base leading-7 text-gray-800">
              The release could not be loaded.
            </p>
          )}
          {model.state === 'unavailable' && (
            <div className="mt-6 space-y-3 text-base leading-7 text-gray-800">
              <p className="break-words">
                Release {model.releaseId} does not include a comparison summary for aggregate totals
                and source checks.
              </p>
              {!model.grantDiff && (
                <p>
                  The comparison was not published with this release. This is different from a
                  finished comparison that found nothing to report.
                </p>
              )}
            </div>
          )}
          {model.state === 'unreadable' && (
            <p className="mt-6 text-base leading-7 break-words text-gray-800">
              Release {model.releaseId} includes a comparison summary, but it could not be read.
            </p>
          )}
          {model.state === 'ready' && (
            <>
              {model.grantDiff?.state === 'ready' && (
                <p className="mt-8 border-t border-gray-200 pt-4 text-sm text-gray-700">
                  The original release summary below lists source checks and compares modeled totals
                  against the run&apos;s reference, which may be a different baseline.
                </p>
              )}
              <SummaryBody
                releaseId={model.releaseId}
                summary={model.summary}
                candidate={model.candidate}
              />
            </>
          )}
        </>
      </article>
    </div>
  )
}
