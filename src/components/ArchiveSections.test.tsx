import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ArchiveSections2026 } from './ArchiveSections'

vi.mock('./ArchivedMap2026', () => ({
  default: ({ map }: { map: string }) => <canvas aria-label={map} />,
}))

afterEach(() => {
  vi.unstubAllGlobals()
})

it('allows multiple desktop maps but unmounts all except one on mobile', async () => {
  const media = new EventTarget()
  vi.stubGlobal('matchMedia', () => media)
  vi.stubGlobal('innerWidth', 768)
  render(<ArchiveSections2026 />)
  const toggle = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

  toggle('Baseline Funding')
  toggle('FY27 Budget Impact')
  expect(await screen.findByLabelText('baseline')).toBeInTheDocument()
  expect(await screen.findByLabelText('fy27')).toBeInTheDocument()

  vi.stubGlobal('innerWidth', 767)
  act(() => {
    media.dispatchEvent(new Event('change'))
  })
  expect(screen.queryByLabelText('baseline')).not.toBeInTheDocument()
  expect(screen.getByLabelText('fy27')).toBeInTheDocument()

  toggle('Grant Terminations')
  expect(screen.queryByLabelText('fy27')).not.toBeInTheDocument()
  expect(screen.getByLabelText('grants')).toBeInTheDocument()
  toggle('Grant Terminations')
  expect(screen.queryByLabelText('grants')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { expanded: true })).not.toBeInTheDocument()

  for (const [index, id] of ['baseline', 'grants', 'fy27', 'fy26', 'idc'].entries()) {
    fireEvent.click(screen.getAllByRole('button')[index])
    const link = screen.getByRole('link', { name: /View full archived map/ })
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('href', `/insights/archive/2026/${id}`)
    expect(link.compareDocumentPosition(screen.getByLabelText(id))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
  }
})
