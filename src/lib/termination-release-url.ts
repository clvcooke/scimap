export const DATA_ROOT = 'https://data.scienceimpacts.org/terminations/releases/'
export const WEBSITE_SELECTION_URL =
  'https://data.scienceimpacts.org/terminations/website-release.json'
const STAGING_ORIGIN = 'https://pub-cab794f486094a0ab3ede3e7ceb28ab4.r2.dev'
export const STAGING_HOST = 'terminations-staging.scimap.pages.dev'
export const STAGING_SELECTION_URL = `${STAGING_ORIGIN}/terminations/staging-release.json`

export function isPreviewHost(hostname: string) {
  return hostname === 'localhost' || hostname.endsWith('.scimap.pages.dev')
}

export function isTerminationReleaseId(id: unknown) {
  return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)
}

export function releaseManifestUrl(releaseId: string): string | undefined {
  if (!isTerminationReleaseId(releaseId)) return undefined
  const staging = /^staging-[0-9]+-[0-9]+$/.test(releaseId)
  if (staging && !isPreviewHost(window.location.hostname)) return undefined
  return `${staging ? `${STAGING_ORIGIN}/releases/` : DATA_ROOT}${releaseId}/manifest.json`
}
