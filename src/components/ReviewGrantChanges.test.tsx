import { afterEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { type GrantChange } from '@/lib/review-grant-diff'
import { ReviewGrantChanges } from './ReviewGrantChanges'

afterEach(cleanup)

it('pages a large comparison and resets to the first page when filtering', () => {
  const changes: GrantChange[] = Array.from({ length: 26 }, (_, index) => ({
    agency: 'nih',
    grantId: `example-${index + 100}`,
    kind: index === 0 ? 'deletion' : 'modification',
    institution: index === 0 ? 'Example University' : 'Sample University',
    records: [],
    fields: [
      { name: 'current', label: 'Current', before: true, after: false },
      { name: 'status', label: 'Status', before: 'Disrupted', after: 'Restored' },
    ],
  }))
  render(<ReviewGrantChanges changes={changes} />)
  expect(screen.getByRole('status')).toHaveTextContent('Showing 1–25 of 26 changed grants')
  expect(screen.getByRole('button', { name: 'Modifications (25)' })).toBeInTheDocument()
  expect(screen.queryByRole('rowheader', { name: /example-125/ })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
  expect(screen.getByRole('status')).toHaveTextContent('Showing 26–26 of 26 changed grants')
  expect(screen.getByRole('rowheader', { name: /example-125/ })).toBeInTheDocument()

  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Example university' } })
  expect(screen.getByRole('status')).toHaveTextContent('Showing 1–1 of 1 changed grants')
  expect(screen.getByRole('rowheader', { name: /Deletion NIH example-100/ })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Modifications (25)' }))
  expect(screen.getByRole('status')).toHaveTextContent('No grants match these filters.')
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})
