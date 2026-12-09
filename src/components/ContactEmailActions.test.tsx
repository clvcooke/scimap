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

  it('offers mailto, Gmail and Outlook compose links with the address prefilled', () => {
    render(<ContactEmailActions email={EMAIL} label="General Inquiries" />)

    expect(screen.getByRole('link', { name: /open your email app/i })).toHaveAttribute(
      'href',
      `mailto:${EMAIL}`,
    )

    const gmail = screen.getByRole('link', { name: /in gmail/i })
    const gmailUrl = new URL(gmail.getAttribute('href') ?? '')
    expect(gmailUrl.origin).toBe('https://mail.google.com')
    expect(gmailUrl.searchParams.get('view')).toBe('cm')
    expect(gmailUrl.searchParams.get('to')).toBe(EMAIL)
    expect(gmail).toHaveAttribute('target', '_blank')
    expect(gmail).toHaveAttribute('rel', 'noopener noreferrer')

    const outlook = screen.getByRole('link', { name: /in outlook/i })
    const outlookUrl = new URL(outlook.getAttribute('href') ?? '')
    expect(outlookUrl.origin).toBe('https://outlook.office.com')
    expect(outlookUrl.pathname).toBe('/mail/deeplink/compose')
    expect(outlookUrl.searchParams.get('to')).toBe(EMAIL)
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
