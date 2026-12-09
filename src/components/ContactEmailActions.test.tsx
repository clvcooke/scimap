import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ContactEmailActions } from './ContactEmailActions'

const EMAIL = 'contact@scienceimpacts.org'

function setClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  })
}

describe('ContactEmailActions', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows the address as plain text, not only inside a link', () => {
    render(<ContactEmailActions email={EMAIL} label="General Inquiries" />)
    const address = screen.getByText(EMAIL)
    expect(address.tagName).toBe('P')
    expect(address.closest('a')).toBeNull()
  })

  it('offers a mailto link and no webmail compose links', () => {
    render(<ContactEmailActions email={EMAIL} label="General Inquiries" />)

    expect(screen.getByRole('link', { name: /open your email app/i })).toHaveAttribute(
      'href',
      `mailto:${EMAIL}`,
    )
    expect(screen.getAllByRole('link')).toHaveLength(1)
  })

  it('copies the address and confirms it visibly', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    setClipboard(writeText)
    render(<ContactEmailActions email={EMAIL} label="General Inquiries" />)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: `Copy ${EMAIL}` }))
    })

    expect(writeText).toHaveBeenCalledWith(EMAIL)
    expect(screen.getByRole('status')).toHaveTextContent(`Copied ${EMAIL} to your clipboard.`)
    expect(screen.getByRole('button', { name: `Copy ${EMAIL}` })).toHaveTextContent('Copied')
  })

  it('selects the address and explains how to copy when the clipboard is unavailable', async () => {
    setClipboard(vi.fn().mockRejectedValue(new Error('denied')))
    render(<ContactEmailActions email={EMAIL} label="General Inquiries" />)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: `Copy ${EMAIL}` }))
    })

    expect(window.getSelection()?.toString()).toBe(EMAIL)
    expect(screen.getByRole('status')).toHaveTextContent(/press ctrl\+c/i)
  })
})
