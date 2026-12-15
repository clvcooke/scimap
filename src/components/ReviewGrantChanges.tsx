import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { formatNumber } from '@/lib/constants'
import { type GrantChange, type GrantChangeKind, formatGrantField } from '@/lib/review-grant-diff'
import { agencyLabel } from '@/lib/review-summary'
import { cn } from '@/lib/utils'

const CATEGORIES = [
  { kind: 'deletion', label: 'Deletions', singular: 'Deletion' },
  { kind: 'modification', label: 'Modifications', singular: 'Modification' },
  { kind: 'insertion', label: 'Insertions', singular: 'Insertion' },
] as const
const PAGE_SIZE = 25
const count = (value: number) => formatNumber(value, 'exact')

export function ReviewGrantChanges({ changes }: { changes: GrantChange[] }) {
  const [kind, setKind] = useState<GrantChangeKind | 'all'>('all')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const groups = useMemo(
    () =>
      CATEGORIES.map((category) => ({
        ...category,
        rows: changes.filter((row) => row.kind === category.kind),
      })),
    [changes],
  )
  const matches = useMemo(() => {
    const search = query.trim().toLowerCase()
    return groups
      .flatMap((group) => (kind === 'all' || kind === group.kind ? group.rows : []))
      .filter((row) =>
        `${row.agency} ${row.grantId} ${row.institution ?? ''}`.toLowerCase().includes(search),
      )
  }, [groups, kind, query])
  const start = page * PAGE_SIZE
  const end = Math.min(start + PAGE_SIZE, matches.length)

  return (
    <section aria-labelledby="grant-changes-heading" className="mt-8">
      <h2 id="grant-changes-heading" className="text-xl font-semibold text-brand-blue">
        Grant changes
      </h2>
      <p className="mt-2 text-sm text-gray-700">
        Deletions appear first. A deletion means the grant is absent from the candidate data, not
        that its funding was restored.
      </p>
      <div
        role="group"
        aria-label="Filter grants by change type"
        className="mt-3 flex flex-wrap gap-2"
      >
        {([{ kind: 'all', label: 'All changes', rows: changes }, ...groups] as const).map(
          (category) => (
            <Button
              key={category.kind}
              variant={kind === category.kind ? 'default' : 'outline'}
              aria-pressed={kind === category.kind}
              onClick={() => {
                setKind(category.kind)
                setPage(0)
              }}
            >
              {category.label} ({count(category.rows.length)})
            </Button>
          ),
        )}
      </div>
      {changes.length === 0 ? (
        <p className="mt-3 text-sm text-gray-700">
          No grant changes were found between these releases.
        </p>
      ) : (
        <>
          <label className="mt-4 block text-sm font-medium">
            Search by grant ID, agency, or institution
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.currentTarget.value)
                setPage(0)
              }}
              className="mt-1 block w-full max-w-sm rounded-md border border-gray-500 bg-white px-2.5 py-1.5"
            />
          </label>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <p role="status" className="mr-auto text-sm text-gray-700">
              {matches.length > 0
                ? `Showing ${count(start + 1)}–${count(end)} of ${count(matches.length)} changed grants`
                : 'No grants match these filters.'}
            </p>
            {matches.length > PAGE_SIZE && (
              <>
                <Button variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>
                  Previous page
                </Button>
                <Button
                  variant="outline"
                  disabled={end === matches.length}
                  onClick={() => setPage(page + 1)}
                >
                  Next page
                </Button>
              </>
            )}
          </div>
          {matches.length > 0 && (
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
                {matches.slice(start, end).map((row) => (
                  <tr
                    key={`${row.agency}:${row.grantId}`}
                    className="border-t border-gray-200 align-top"
                  >
                    <th scope="row" className="px-2 py-2 font-normal wrap-anywhere sm:px-3">
                      <div
                        className={cn('font-semibold', row.kind === 'deletion' && 'text-red-800')}
                      >
                        {CATEGORIES.find((category) => category.kind === row.kind)?.singular}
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
          )}
        </>
      )}
    </section>
  )
}
