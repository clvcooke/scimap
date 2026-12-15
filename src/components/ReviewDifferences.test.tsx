import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { routeTree } from '@/routeTree.gen'
import { ReviewDifferences } from './ReviewDifferences'
import { loadReviewSummary, type ReviewLoad } from '@/lib/review-summary'
import {
  REAL_CANDIDATE,
  REVIEW_SCENARIOS,
  SYNTHETIC_MISSING_BASELINE,
  SYNTHETIC_MIXED_WEEKS,
  SYNTHETIC_NAMED_FIELDS,
  SYNTHETIC_NO_SUMMARY,
  SYNTHETIC_NOT_FOUND,
  SYNTHETIC_UNREADABLE,
  type ReviewScenario,
} from '@/lib/review-summary.fixture'

afterEach(cleanup)

/** Load a scenario through the real loader, as the route does. */
async function load(scenario: ReviewScenario): Promise<ReviewLoad> {
  const fetcher = vi.fn(() =>
    Promise.resolve(
      scenario.manifest
        ? new Response(JSON.stringify(scenario.manifest), { status: 200 })
        : new Response('missing', { status: 404 }),
    ),
  )
  return loadReviewSummary(scenario.id, fetcher)
}

async function renderScenario(scenario: ReviewScenario) {
  return render(<ReviewDifferences model={await load(scenario)} />)
}

function agencyCard(name: 'NIH' | 'NSF') {
  return screen.getByRole('region', { name })
}

describe('review differences page', () => {
  it('shows the real candidate with its dates kept apart from the reference week', async () => {
    const { container } = await renderScenario(REAL_CANDIDATE)
    expect(screen.getByText(/only includes the older comparison summary/)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Grant changes' })).toBeNull()
    const candidate = screen.getByRole('region', { name: 'Candidate' })
    expect(within(candidate).getByText(REAL_CANDIDATE.id)).toBeInTheDocument()
    expect(within(candidate).getByText('November 24, 2026')).toBeInTheDocument()
    expect(within(candidate).getByText('November 20, 2026')).toBeInTheDocument()
    const reference = screen.getByRole('region', { name: 'Reference' })
    expect(within(reference).getByText('Week of October 23, 2026')).toBeInTheDocument()
    expect(
      within(reference).getByText('This page does not confirm that the reference was approved.'),
    ).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/approved reference/i)

    const nih = agencyCard('NIH')
    expect(within(nih).getAllByText('6 totals changed')).not.toHaveLength(0)
    const rows = within(
      within(nih).getByRole('list', { name: 'NIH totals that changed by more than 0.1%' }),
    ).getAllByRole('listitem')
    expect(rows.map((row) => row.textContent)).toEqual([
      'current funding loss-2.0%',
      'current economic impact-1.9%',
      'current job loss-1.7%',
      'cumulative funding loss-0.14%',
      'cumulative economic impact-0.14%',
      'cumulative job loss-0.14%',
    ])
    expect(
      within(nih).getByText('Reference and candidate totals were not included, only the change.'),
    ).toBeInTheDocument()
    expect(within(nih).getByText('Columns were removed.')).toBeInTheDocument()
    expect(
      within(nih).getByText(
        'Which columns changed was not included, so the effect on the analysis is not assessed.',
      ),
    ).toBeInTheDocument()

    const nsf = agencyCard('NSF')
    expect(within(nsf).getByText('No NSF total changed by more than 0.1%.')).toBeInTheDocument()
    expect(within(nsf).queryByRole('list', { name: /totals that changed/ })).toBeNull()

    const glance = screen.getByRole('region', { name: 'At a glance' })
    expect(within(glance).getByText('Largest: current funding loss -2.0%')).toBeInTheDocument()
  })

  it('shows signed changes with reference and candidate totals only where provided', async () => {
    await renderScenario(SYNTHETIC_NAMED_FIELDS)
    const nih = agencyCard('NIH')
    expect(within(nih).getByText('Reference $1.2B → candidate $1.1B')).toBeInTheDocument()
    expect(within(nih).getByText('-1.5%')).toBeInTheDocument()
    const nsf = agencyCard('NSF')
    expect(within(nsf).getByText('+2.4%')).toBeInTheDocument()
    expect(
      within(nsf).getByText('Reference and candidate totals were not included, only the change.'),
    ).toBeInTheDocument()
  })

  it('names allowlisted source fields and whether each affects the analysis', async () => {
    await renderScenario(SYNTHETIC_NAMED_FIELDS)
    const nih = agencyCard('NIH')
    expect(within(nih).getByText('A required source check did not pass.')).toBeInTheDocument()
    expect(within(nih).getByText('Columns were added and removed.')).toBeInTheDocument()
    const country = within(nih).getByText('org_country').closest('li')!
    expect(country.textContent).toBe(
      'org_country Removed; affects the analysis: the analysis reads this field.',
    )
    expect(within(nih).getByText('topics').closest('li')!.textContent).toContain(
      'does not affect the analysis',
    )
    expect(within(nih).getByText('restoration_indicators').closest('li')!.textContent).toContain(
      'effect on the analysis not assessed',
    )
    expect(
      within(nih).getByText(
        '1 other column changed without a public name; effect on the analysis not assessed.',
      ),
    ).toBeInTheDocument()
    expect(
      within(agencyCard('NSF')).getByText('No column changes were reported.'),
    ).toBeInTheDocument()
  })

  it('keeps a missing baseline and an uncompared agency distinct from no change', async () => {
    await renderScenario(SYNTHETIC_MISSING_BASELINE)
    const nih = agencyCard('NIH')
    expect(within(nih).getByText('No significant change')).toBeInTheDocument()
    expect(
      within(nih).getByText(
        'Columns were not compared: the run had no earlier copy of this file to compare with.',
      ),
    ).toBeInTheDocument()
    const nsf = agencyCard('NSF')
    expect(within(nsf).getByText('Not compared')).toBeInTheDocument()
    expect(within(nsf).getByText(/This is not the same as no change/)).toBeInTheDocument()
    expect(within(nsf).queryByText(/No NSF total changed/)).toBeNull()
    expect(screen.queryByText(/No column changes/)).toBeNull()
  })

  it('shows each agency week when the agencies were compared at different weeks', async () => {
    await renderScenario(SYNTHETIC_MIXED_WEEKS)
    const reference = screen.getByRole('region', { name: 'Reference' })
    expect(
      within(reference).getByText('Different weeks for each agency (shown below)'),
    ).toBeInTheDocument()
    expect(
      within(agencyCard('NIH')).getByText('Compared at the week of November 27, 2026'),
    ).toBeInTheDocument()
    expect(
      within(agencyCard('NSF')).getByText('Compared at the week of October 16, 2026'),
    ).toBeInTheDocument()
    expect(within(agencyCard('NIH')).getByText('Incomplete')).toBeInTheDocument()
    expect(
      within(agencyCard('NIH')).getByText('Source-file checks were not included in this summary.'),
    ).toBeInTheDocument()
  })

  it('keeps unpublished, unreadable, missing, and invalid releases apart', async () => {
    const { unmount } = await renderScenario(SYNTHETIC_NO_SUMMARY)
    expect(screen.getByText(/does not include a comparison summary/)).toBeInTheDocument()
    expect(screen.getByText(/different from a finished comparison/)).toBeInTheDocument()
    unmount()

    const unreadable = await renderScenario(SYNTHETIC_UNREADABLE)
    expect(
      screen.getByText(/includes a comparison summary, but it could not be read/),
    ).toBeInTheDocument()
    expect(unreadable.container.textContent).not.toContain('Example University')
    unreadable.unmount()

    const missing = await renderScenario(SYNTHETIC_NOT_FOUND)
    expect(
      screen.getByText('No published release was found for that identifier.'),
    ).toBeInTheDocument()
    missing.unmount()

    render(<ReviewDifferences model={{ state: 'invalid' }} />)
    expect(screen.getByText('That release identifier is not valid.')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Candidate' })).toBeNull()
  })

  it('has a reading order without focus stops and with nested headings', async () => {
    for (const scenario of REVIEW_SCENARIOS) {
      const { container, unmount } = await renderScenario(scenario)
      const article = container.querySelector('article')!
      expect(
        article.querySelectorAll('a[href], button, input, select, textarea, [tabindex]'),
      ).toHaveLength(0)
      const levels = [...article.querySelectorAll('h1, h2, h3, h4')].map((heading) =>
        Number(heading.tagName[1]),
      )
      expect(levels[0]).toBe(1)
      levels
        .slice(1)
        .forEach((level, index) => expect(level - levels[index]).toBeLessThanOrEqual(1))
      unmount()
    }
  })

  it('reads in a 30-second order: candidate, reference, at a glance, then agencies', async () => {
    const { container } = await renderScenario(REAL_CANDIDATE)
    const headings = [...container.querySelectorAll('h2, h3')].map((heading) => heading.textContent)
    expect(headings).toEqual(['Candidate', 'Reference', 'At a glance', 'By agency', 'NIH', 'NSF'])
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
      expect(screen.queryByText(/synthetic/i)).not.toBeInTheDocument()
      expect(fetcher).toHaveBeenCalledOnce()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
