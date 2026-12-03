import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { routeTree } from '@/routeTree.gen'
import { ReviewDifferences } from './ReviewDifferences'
import type { ReviewSummary } from '@/lib/review-summary'
import { OCTOBER_FIXTURE } from '@/lib/review-summary.fixture'

afterEach(cleanup)

const emptySummary: ReviewSummary = {
  ...OCTOBER_FIXTURE,
  changes: [],
  sourceFiles: [
    { source: 'nih', requiredCheck: 'passed', columnChange: 'none' },
    { source: 'nsf', requiredCheck: 'passed', columnChange: 'none' },
  ],
}

describe('review differences page', () => {
  it('renders a comparison without offering a download', () => {
    const { container } = render(
      <ReviewDifferences
        model={{ state: 'ready', releaseId: OCTOBER_FIXTURE.releaseId, summary: OCTOBER_FIXTURE }}
      />,
    )
    expect(
      screen.getByRole('heading', { level: 1, name: 'Review differences' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/NIH current loss is down about 2.0%/)).toBeInTheDocument()
    expect(screen.getByText(/NIH overall loss is up about 2.4%/)).toBeInTheDocument()
    expect(
      screen.getByRole('table', {
        name: 'Significant aggregate changes since the comparison reference',
      }),
    ).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Previous total' })).toBeInTheDocument()
    expect(screen.getAllByText('Not provided')).toHaveLength(2)
    expect(screen.getByRole('heading', { name: 'Source file notices' })).toBeInTheDocument()
    expect(screen.getAllByText(/columns were removed/)).toHaveLength(2)
    expect(screen.getByText(/not a failed run/)).toBeInTheDocument()
    expect(screen.getAllByText(/does not approve the data/).length).toBeGreaterThan(0)
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.innerHTML).not.toContain('download')
    expect(container.innerHTML).not.toContain('<script')
    expect(screen.queryByText(/grant/i)).not.toBeInTheDocument()
    expect(container.querySelector('.overflow-x-auto')).not.toBeNull()
  })

  it('keeps an old release distinct from a finished comparison with nothing to report', () => {
    const { unmount } = render(
      <ReviewDifferences model={{ state: 'unavailable', releaseId: '2026-10-05d' }} />,
    )
    expect(screen.getByText(/does not include a comparison summary/)).toBeInTheDocument()
    expect(screen.getByText(/different from a finished comparison/)).toBeInTheDocument()
    expect(screen.queryByText(/no column changes were recorded/)).not.toBeInTheDocument()
    unmount()

    render(
      <ReviewDifferences
        model={{ state: 'ready', releaseId: emptySummary.releaseId, summary: emptySummary }}
      />,
    )
    expect(screen.getByText(/No NIH aggregate measure moved enough to list/)).toBeInTheDocument()
    expect(screen.getAllByText(/no column changes were recorded/)).toHaveLength(2)
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('does not call an unspecified reference the approved reference', () => {
    const summary: ReviewSummary = { ...OCTOBER_FIXTURE, reference: 'unspecified' }
    render(<ReviewDifferences model={{ state: 'ready', releaseId: summary.releaseId, summary }} />)
    expect(screen.queryByText(/approved reference/)).not.toBeInTheDocument()
    expect(screen.getByText(/compared with the recorded reference/)).toBeInTheDocument()
  })

  it('states invalid and missing releases without a summary table', () => {
    const { unmount } = render(<ReviewDifferences model={{ state: 'invalid' }} />)
    expect(screen.getByText('That release identifier is not valid.')).toBeInTheDocument()
    unmount()
    render(<ReviewDifferences model={{ state: 'not-found' }} />)
    expect(
      screen.getByText('No published release was found for that identifier.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})

describe('review route', () => {
  it('does not serve a built-in synthetic example at /review/preview', async () => {
    const fetcher = vi.fn(() => Promise.resolve(new Response('missing', { status: 404 })))
    vi.stubGlobal('fetch', fetcher)
    try {
      const router = createRouter({
        routeTree,
        history: createMemoryHistory({ initialEntries: ['/review/preview'] }),
      })
      render(<RouterProvider router={router} />)
      expect(
        await screen.findByText('No published release was found for that identifier.'),
      ).toBeInTheDocument()
      expect(screen.queryByText(/synthetic example/)).not.toBeInTheDocument()
      expect(fetcher).toHaveBeenCalledOnce()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
