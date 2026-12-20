import { lazy, Suspense, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { ArchiveMap } from '@/data/archive-2026/snapshot'
import { archivePath } from '@/lib/map-archive'
import { useIsMobile } from '@/hooks/use-mobile'

const ArchivedMap2026 = lazy(() => import('./ArchivedMap2026'))
const archiveEntries = [
  ['baseline', 'Baseline Funding'],
  ['grants', 'Grant Terminations'],
  ['fy27', 'FY27 Budget Impact'],
  ['fy26', 'FY26 Budget Impact'],
  ['idc', 'Research Infrastructure Funding Cuts (IDC)'],
] as const

export function ArchiveSection({
  title,
  open,
  onToggle,
  children,
}: {
  title: string
  open: boolean
  onToggle: () => void
  children: React.ReactNode
}) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white shadow-sm">
      <button
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full cursor-pointer items-center justify-between px-5 py-4 text-left text-lg font-semibold text-gray-900 hover:bg-gray-50"
      >
        {title}
        <ChevronDown
          className={`h-5 w-5 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && <div className="border-t border-gray-200 py-5 md:px-5">{children}</div>}
    </div>
  )
}

export function ArchiveSections2026() {
  const mobile = useIsMobile()
  const [expanded, setExpanded] = useState<ArchiveMap[]>([])
  if (mobile && expanded.length > 1) setExpanded(expanded.slice(-1))

  return archiveEntries.map(([map, title]) => {
    const open = expanded.includes(map)
    return (
      <ArchiveSection
        key={map}
        title={title}
        open={open}
        onToggle={() => {
          if (open) setExpanded(expanded.filter((id) => id !== map))
          else setExpanded(mobile ? [map] : [...expanded, map])
        }}
      >
        <a
          href={`${archivePath}${map}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mx-5 inline-block font-semibold text-brand-blue underline underline-offset-4 hover:text-brand-blue-light md:mx-0"
        >
          View full archived map <span aria-hidden="true">↗</span>
          <span className="sr-only">: {title} (opens in a new tab)</span>
        </a>
        <Suspense fallback={<p role="status">Loading archived map…</p>}>
          <ArchivedMap2026 map={map} />
        </Suspense>
      </ArchiveSection>
    )
  })
}
