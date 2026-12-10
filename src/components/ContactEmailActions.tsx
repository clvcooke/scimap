import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Mail } from 'lucide-react'

type CopyState = 'idle' | 'copied' | 'manual'

const actionClass =
  'inline-flex min-h-10 items-center gap-2 rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-sm font-semibold text-brand-blue transition-colors hover:border-brand-blue hover:bg-brand-blue/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2'

/** The email address as plain, selectable text, plus a button that opens the
 *  visitor's mail app and a button that copies the address. A bare `mailto:`
 *  link does nothing visible without a default mail app (common for webmail
 *  users), so the address must stay readable and copyable on its own. */
export function ContactEmailActions({
  email,
  label,
}: {
  email: string
  /** Name of the contact (e.g. "General Inquiries"), used in accessible labels. */
  label: string
}) {
  const [copyState, setCopyState] = useState<CopyState>('idle')
  const addressRef = useRef<HTMLParagraphElement>(null)
  const resetTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(resetTimer.current), [])

  const selectAddress = () => {
    const node = addressRef.current
    const selection = window.getSelection()
    if (!node || !selection) return
    const range = document.createRange()
    range.selectNodeContents(node)
    selection.removeAllRanges()
    selection.addRange(range)
  }

  const copyAddress = async () => {
    clearTimeout(resetTimer.current)
    try {
      await navigator.clipboard.writeText(email)
      setCopyState('copied')
    } catch {
      // Clipboard API unavailable or denied: select the address instead so
      // the visitor can copy it with their keyboard.
      selectAddress()
      setCopyState('manual')
    }
    resetTimer.current = setTimeout(() => setCopyState('idle'), 4000)
  }

  return (
    <div className="mt-6">
      <p ref={addressRef} className="select-all break-all text-lg font-semibold text-brand-blue">
        {email}
      </p>
      <div role="group" aria-label={`Ways to email ${label}`} className="mt-4 flex flex-wrap gap-2">
        <a
          href={`mailto:${email}`}
          className={actionClass}
          aria-label={`Open your email app to write to ${email}`}
        >
          <Mail className="h-4 w-4" aria-hidden="true" />
          Email app
        </a>
        <button
          type="button"
          onClick={() => void copyAddress()}
          className={actionClass}
          aria-label={`Copy ${email}`}
        >
          {copyState === 'copied' ? (
            <Check className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Copy className="h-4 w-4" aria-hidden="true" />
          )}
          {copyState === 'copied' ? 'Copied' : 'Copy address'}
        </button>
      </div>
      <p role="status" className="mt-2 min-h-5 text-sm text-gray-600">
        {copyState === 'copied' && `Copied ${email} to your clipboard.`}
        {copyState === 'manual' && 'Address selected. Press Ctrl+C (or ⌘C on a Mac) to copy it.'}
      </p>
    </div>
  )
}
