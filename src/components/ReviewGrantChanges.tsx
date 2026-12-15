import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { formatNumber } from '@/lib/constants'
import {
  CATEGORIES,
  type GrantChange,
  type GrantChangeKind,
  type GrantDiff,
  formatGrantField,
} from '@/lib/review-grant-diff'
import { agencyLabel } from '@/lib/review-summary'
import { cn } from '@/lib/utils'

const LABELS: Record<GrantChangeKind, string> = {
  deletion: 'Deletion',
  modification: 'Modification',
  insertion: 'Insertion',
}
const PAGE_SIZE = 25
const count = (value: number) => formatNumber(value, 'exact')

export function ReviewGrantChanges({
  changes,
  changedTotals,
}: {
  changes: GrantChange[]
  changedTotals: GrantDiff['totals'][number]['agency'][]
}) {
  const [page, setPage] = useState(0)
  const groups = useMemo(
    () =>
      CATEGORIES.map((kind) => ({
        kind,
        rows: changes.filter((row) => row.kind === kind),
      })),
    [changes],
  )
  const rows = useMemo(() => groups.flatMap((group) => group.rows), [groups])
  const unlistedAgencies = changedTotals
    .filter((agency) => agency !== 'combined')
    .filter((agency) => !changes.some((row) => row.agency === agency))
  const start = page * PAGE_SIZE
  const end = Math.min(start + PAGE_SIZE, rows.length)

  return (
    <section aria-labelledby="grant-changes-heading" className="mt-8">
      <h2 id="grant-changes-heading" className="text-xl font-semibold text-brand-blue">
        Grant changes
      </h2>
      <p className="mt-2 text-sm text-gray-700">
        Deletions appear first. A deletion means the grant is absent from the candidate data, not
        that its funding was restored.
      </p>
      <ul className="mt-3 flex flex-wrap gap-4 font-medium">
        {groups.map(({ kind, rows }) => (
          <li key={kind}>
            {LABELS[kind]}s ({count(rows.length)})
          </li>
        ))}
      </ul>
      {changes.length === 0 ? (
        <p className="mt-3 text-sm text-gray-700">
          {changedTotals.length > 0
            ? 'Totals changed, but no individual grant changes were listed. Check the release before approving.'
            : 'No grant changes were found between these releases.'}
        </p>
      ) : (
        <>
          {unlistedAgencies.map((agency) => (
            <p key={agency} className="mt-3 text-sm text-gray-700">
              {agencyLabel(agency)} totals changed, but no individual {agencyLabel(agency)} grant
              changes were listed. Check the release before approving.
            </p>
          ))}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <p role="status" className="mr-auto text-sm text-gray-700">
              Showing {count(start + 1)}–{count(end)} of {count(rows.length)} changed grants
            </p>
            {rows.length > PAGE_SIZE && (
              <>
                <Button variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>
                  Previous page
                </Button>
                <Button
                  variant="outline"
                  disabled={end === rows.length}
                  onClick={() => setPage(page + 1)}
                >
                  Next page
                </Button>
              </>
            )}
          </div>
          <table className="mt-3 w-full table-fixed border-collapse border border-gray-200 bg-white text-left text-sm">
            <caption className="sr-only">Changed grants</caption>
            <thead className="bg-gray-100">
              <tr>
                <th scope="col" className="w-2/5 px-2 py-2 sm:px-3">
                  Grant and institution
                </th>
                <th scope="col" className="px-2 py-2 sm:px-3">
                  What changed
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(start, end).map((row) => (
                <tr
                  key={`${row.agency}:${row.grantId}`}
                  className="border-t border-gray-200 align-top"
                >
                  <th scope="row" className="px-2 py-2 font-normal wrap-anywhere sm:px-3">
                    <div className={cn('font-semibold', row.kind === 'deletion' && 'text-red-800')}>
                      {LABELS[row.kind]}
                    </div>
                    <div className="font-semibold">
                      {agencyLabel(row.agency)} {row.grantId}
                    </div>
                    <div className="text-gray-700">
                      {row.institution ?? 'Institution not recorded'}
                    </div>
                  </th>
                  <td className="px-2 py-2 wrap-anywhere sm:px-3">
                    {[{ identity: '', fields: row.fields }, ...row.records].map(
                      ({ identity, fields }, index) => (
                        <div key={index} className="mb-2 last:mb-0">
                          {identity && <div className="font-semibold">{identity}</div>}
                          <ul className="space-y-2">
                            {fields.map((field) => (
                              <li key={field.name}>
                                <span className="block font-medium">{field.label}</span>
                                {row.kind !== 'insertion' && (
                                  <div>Before: {formatGrantField(field, field.before)}</div>
                                )}
                                {row.kind !== 'deletion' && (
                                  <div>After: {formatGrantField(field, field.after)}</div>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ),
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  )
}
