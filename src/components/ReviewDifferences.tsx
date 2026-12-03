import {
  agencyLabel,
  changesSummary,
  comparisonIntro,
  formatAboutPercent,
  formatAggregate,
  formatIsoDate,
  measureLabel,
  sourceSummary,
  type ReviewLoad,
  type ReviewSummary,
} from '@/lib/review-summary'

function SummaryBody({ summary, preview }: { summary: ReviewSummary; preview: boolean }) {
  const showRaw = summary.changes.some(
    (change) => change.previous !== undefined && change.current !== undefined,
  )
  return (
    <>
      {preview && (
        <p className="mt-4 rounded-md border border-gray-200 bg-white p-4 text-sm leading-6 text-gray-700">
          This is a synthetic example shaped like the October 23 comparison. The round totals are
          demonstration figures, not a published candidate.
        </p>
      )}
      <p className="mt-4 text-base leading-7 text-gray-800">{comparisonIntro(summary)}</p>
      <p className="mt-3 text-base leading-7 text-gray-800">{changesSummary(summary)}</p>
      <section className="mt-8" aria-labelledby="significant-changes-heading">
        <h2 id="significant-changes-heading" className="text-xl font-semibold text-brand-blue">
          Significant changes
        </h2>
        {summary.changes.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[36rem] border-collapse text-left text-sm">
              <caption className="sr-only">
                Significant aggregate changes since the comparison reference
              </caption>
              <thead>
                <tr className="border-b border-gray-300 text-gray-600">
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Agency
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Measure
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Change
                  </th>
                  {showRaw && (
                    <>
                      <th scope="col" className="px-3 py-2 font-semibold">
                        Previous total
                      </th>
                      <th scope="col" className="px-3 py-2 font-semibold">
                        New total
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {summary.changes.map((change) => (
                  <tr
                    key={`${change.agency}-${change.measure}`}
                    className="border-b border-gray-200 align-top"
                  >
                    <th scope="row" className="px-3 py-3 font-medium text-gray-900">
                      {agencyLabel(change.agency)}
                    </th>
                    <td className="px-3 py-3 text-gray-800">{measureLabel(change.measure)}</td>
                    <td className="px-3 py-3 text-gray-800">{formatAboutPercent(change.change)}</td>
                    {showRaw && (
                      <>
                        <td className="px-3 py-3 text-gray-800">
                          {change.previous === undefined
                            ? 'Not provided'
                            : formatAggregate(change.measure, change.previous)}
                        </td>
                        <td className="px-3 py-3 text-gray-800">
                          {change.current === undefined
                            ? 'Not provided'
                            : formatAggregate(change.measure, change.current)}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="mt-8" aria-labelledby="source-file-notices-heading">
        <h2 id="source-file-notices-heading" className="text-xl font-semibold text-brand-blue">
          Source file notices
        </h2>
        <p className="mt-3 text-sm leading-6 text-gray-600">
          {summary.sourceFiles.some((file) => file.requiredCheck === 'failed')
            ? 'This page does not approve the data. A required source check that did not pass is listed with the other source-file notices.'
            : 'A source-file notice is not a failed run, and this page does not approve the data.'}
        </p>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-base leading-7 text-gray-800">
          {sourceSummary(summary).map((sentence) => (
            <li key={sentence}>{sentence}</li>
          ))}
        </ul>
      </section>
      {(summary.comparisonWeek !== undefined || summary.asOf !== undefined) && (
        <dl className="mt-8 grid gap-3 text-sm text-gray-700 sm:grid-cols-2">
          {summary.comparisonWeek !== undefined && (
            <div>
              <dt className="font-semibold text-gray-900">Comparison week</dt>
              <dd>{formatIsoDate(summary.comparisonWeek)}</dd>
            </div>
          )}
          {summary.asOf !== undefined && (
            <div>
              <dt className="font-semibold text-gray-900">Data cutoff</dt>
              <dd>{formatIsoDate(summary.asOf)}</dd>
            </div>
          )}
        </dl>
      )}
    </>
  )
}

export function ReviewDifferences({ model }: { model: ReviewLoad | { state: 'loading' } }) {
  return (
    <div className="w-full flex-1 bg-neutral-50 px-4 py-8 md:px-6 md:py-10">
      <article className="mx-auto w-full max-w-3xl">
        <h1 className="text-2xl font-bold text-brand-blue md:text-3xl">Review differences</h1>
        <p className="mt-3 text-base leading-7 text-gray-700">
          This page compares one candidate with the approved reference. It does not approve the
          data.
        </p>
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
          <p className="mt-6 text-base leading-7 text-gray-800">The release could not be loaded.</p>
        )}
        {model.state === 'unavailable' && (
          <div className="mt-6 space-y-3 text-base leading-7 text-gray-800">
            <p>Release {model.releaseId} does not include a comparison summary.</p>
            <p>
              The comparison was not published with this release. This is different from a finished
              comparison that found nothing to report.
            </p>
          </div>
        )}
        {model.state === 'unreadable' && (
          <p className="mt-6 text-base leading-7 text-gray-800">
            Release {model.releaseId} includes a comparison summary, but it could not be read.
          </p>
        )}
        {(model.state === 'preview' || model.state === 'ready') && (
          <>
            {model.state === 'ready' && (
              <p className="mt-4 text-sm font-medium text-gray-600">Release {model.releaseId}</p>
            )}
            <SummaryBody summary={model.summary} preview={model.state === 'preview'} />
          </>
        )}
      </article>
    </div>
  )
}
