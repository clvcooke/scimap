import { createFileRoute, notFound } from '@tanstack/react-router'
import ArchivedMap2026 from '@/components/ArchivedMap2026'
import pages from '@/data/archive-2026/pages.json'
import { archiveReady } from '@/lib/map-archive'
import { useScrollToTop, validateMapSearch } from '@/lib/map-search-params'

export const Route = createFileRoute('/insights/archive/2026/$map')({
  validateSearch: validateMapSearch,
  loader: ({ params }) => {
    if (!archiveReady || !Object.hasOwn(pages, params.map)) notFound({ throw: true })
    return params.map as keyof typeof pages
  },
  component: ArchivePage,
})

function ArchivePage() {
  const map = Route.useLoaderData()
  const search = Route.useSearch()
  useScrollToTop(search.lat, search.lng)
  return <ArchivedMap2026 map={map} fullPage={search} />
}
