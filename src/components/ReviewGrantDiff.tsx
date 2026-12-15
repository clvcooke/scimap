import { formatCurrency, formatNumber } from '@/lib/constants'
import { type GrantDiff } from '@/lib/review-grant-diff'
import { agencyLabel } from '@/lib/review-summary'
import { ReviewGrantChanges } from './ReviewGrantChanges'

export function ReviewGrantDiff({ diff }: { diff: GrantDiff }) {
  const changedTotals = diff.totals
    .filter(({ current, cumulative }) =>
      [current.grants, current.funding, cumulative.grants, cumulative.funding].some(
        ({ change }) => change !== null && change !== 0,
      ),
    )
    .map(({ agency }) => agency)
  return (
    <>
      <section aria-labelledby="grant-totals-heading" className="mt-6">
        <h2 id="grant-totals-heading" className="text-xl font-semibold text-brand-blue">
          Grant counts and funding losses
        </h2>
        <dl className="mt-3 grid gap-2 rounded-lg border border-gray-200 bg-white p-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="font-medium">Before · comparison release</dt>
            <dd className="font-mono text-xs wrap-anywhere">
              {diff.previousReleaseId ?? 'Not available'}
            </dd>
          </div>
          <div>
            <dt className="font-medium">After · candidate release</dt>
            <dd className="font-mono text-xs wrap-anywhere">{diff.releaseId}</dd>
          </div>
        </dl>
        <p className="mt-3 text-sm text-gray-700">
          <strong>Current</strong> covers grants still disrupted. <strong>Cumulative</strong> covers
          all recorded disruptions, including grants that were later restored. A restored grant
          leaves Current but stays in Cumulative.
        </p>
        <p className="mt-2 text-sm text-gray-700">
          NIH totals count subaward records, so they can differ from the number of grants listed.
        </p>
        <div
          role="region"
          aria-label="Scrollable grant totals"
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users must be able to scroll narrow tables.
          tabIndex={0}
          className="mt-3 overflow-x-auto rounded-lg border border-gray-200"
        >
          <table className="min-w-full border-collapse bg-white text-left text-sm tabular-nums">
            <caption className="sr-only">Before and after grant totals</caption>
            <thead className="bg-gray-100">
              <tr>
                <th scope="col" className="px-3 py-2">
                  Measure
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Before
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  After
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Change
                </th>
              </tr>
            </thead>
            {diff.totals.map(({ agency, current, cumulative }) => (
              <tbody key={agency}>
                <tr className="border-t border-gray-200">
                  <th colSpan={4} scope="rowgroup" className="bg-gray-50 px-3 py-1.5">
                    {agency === 'combined' ? 'All agencies' : agencyLabel(agency)}
                  </th>
                </tr>
                {(
                  [
                    ['Current grants', current.grants, formatNumber],
                    ['Current funding loss', current.funding, formatCurrency],
                    ['Cumulative grants', cumulative.grants, formatNumber],
                    ['Cumulative funding loss', cumulative.funding, formatCurrency],
                  ] as const
                ).map(([label, value, format]) => (
                  <tr key={label} className="border-t border-gray-200">
                    <th scope="row" className="px-3 py-2 font-medium">
                      {label}
                    </th>
                    <td className="px-3 py-2 text-right">
                      {value.before === null ? 'Unavailable' : format(value.before, 'exact')}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {value.after === null ? 'Unavailable' : format(value.after, 'exact')}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold">
                      {value.change === null
                        ? 'Unavailable'
                        : `${value.change > 0 ? '+' : ''}${format(value.change, 'exact')}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </section>
      {diff.changes === null ? (
        <p className="mt-4 font-medium">
          The grant-level comparison is unavailable. This does not mean there were no changes.
        </p>
      ) : (
        <ReviewGrantChanges changes={diff.changes} changedTotals={changedTotals} />
      )}
    </>
  )
}
