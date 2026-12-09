/** Compose links for the Contact page. A bare `mailto:` link only works when
 *  the visitor has a default mail app configured; webmail users get nothing
 *  when they click it. These builders give them direct compose links for the
 *  common webmail providers, with the address prefilled. */

export function mailtoUrl(email: string): string {
  return `mailto:${email}`
}

export function gmailComposeUrl(email: string): string {
  const params = new URLSearchParams({ view: 'cm', fs: '1', to: email })
  return `https://mail.google.com/mail/?${params.toString()}`
}

/** Outlook on the web compose deeplink. */
export function outlookComposeUrl(email: string): string {
  const params = new URLSearchParams({ to: email })
  return `https://outlook.office.com/mail/deeplink/compose?${params.toString()}`
}
