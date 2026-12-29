import type { ReactNode } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useIsMobile } from '@/hooks/use-mobile'
import { getReportCardData } from '@/lib/report-card-data'
import { Events, track, setPersonProperties } from '@/lib/analytics'
import ReportCard from './ReportCard'

vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: vi.fn() }))
vi.mock('@tanstack/react-router', () => ({ Link: () => null }))
vi.mock('./ColorScale', () => ({ default: () => null }))
vi.mock('@/lib/analytics', async (original) => ({
  ...(await original<typeof import('@/lib/analytics')>()),
  track: vi.fn(),
  setPersonProperties: vi.fn(),
}))
vi.mock('@/lib/card-preview', () => ({
  cardPreview: true,
  markLayers: vi.fn(),
  previewTileEvents: () => ({}),
  previewMapEvents: { onIdle: vi.fn(), onError: vi.fn() },
  useCardDownload: () => false,
}))
vi.mock('@deck.gl/react', () => ({
  default: ({ children, onAfterRender }: { children: ReactNode; onAfterRender?: unknown }) => (
    <div data-testid="deck" data-verified={!!onAfterRender}>
      {children}
    </div>
  ),
}))
vi.mock('react-map-gl/maplibre', () => ({
  Map: ({ onIdle, onError }: { onIdle?: unknown; onError?: unknown }) => (
    <div data-testid="basemap" data-idle={!!onIdle} data-error={!!onError} />
  ),
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

it.each([
  ['fy26', 'District 98', null, undefined],
  ['fy27', 'No District', 'Eleanor Holmes Norton (D)', 'D'],
] as const)(
  'preserves the %s direct DC-98 title and roster attribution',
  (year, title, name, party) => {
    const data = getReportCardData('DC', '98', year)!
    render(<ReportCard data={data} fiscalYear={year} />)
    expect(screen.getByText(new RegExp(`District of Columbia ${title} —`))).toBeInTheDocument()
    expect(data.representativeName).toBe(name)
    expect(track).toHaveBeenCalledWith(
      Events.SCORECARD_VIEWED,
      expect.objectContaining({
        district_id: '98',
        rep_name: name,
        rep_party: party,
      }),
    )
    expect(setPersonProperties).toHaveBeenCalledWith(
      expect.objectContaining({ last_rep_party_viewed: party }),
    )
  },
)

it.each([
  ['fy26', false, 2],
  ['fy26', true, 1],
  ['fy27', false, 2],
  ['fy27', true, 1],
] as const)(
  'only attaches FY27 verification to FY27 maps (%s, mobile %s)',
  (year, mobile, count) => {
    vi.mocked(useIsMobile).mockReturnValue(mobile)
    render(<ReportCard data={getReportCardData('AL', '01', year)!} fiscalYear={year} />)
    const enabled = String(year === 'fy27')
    const decks = screen.getAllByTestId('deck')
    const maps = screen.getAllByTestId('basemap')
    expect(decks).toHaveLength(count)
    expect(maps).toHaveLength(count)
    for (const deck of decks) expect(deck.dataset.verified).toBe(enabled)
    for (const map of maps) {
      expect(map.dataset.idle).toBe(enabled)
      expect(map.dataset.error).toBe(enabled)
    }
  },
)
