import { useEffect, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { ReviewDifferences } from '@/components/ReviewDifferences'
import { loadReviewSummary, type ReviewLoad } from '@/lib/review-summary'

export const Route = createFileRoute('/review/$releaseId')({
  component: ReviewPage,
})

function ReviewLoader({ releaseId }: { releaseId: string }) {
  const [model, setModel] = useState<ReviewLoad | { state: 'loading' }>({ state: 'loading' })

  useEffect(() => {
    let active = true
    loadReviewSummary(releaseId)
      .then((result) => {
        if (active) setModel(result)
      })
      .catch(() => {
        if (active) setModel({ state: 'error' })
      })
    return () => {
      active = false
    }
  }, [releaseId])

  return <ReviewDifferences model={model} />
}

function ReviewPage() {
  const { releaseId } = Route.useParams()
  return <ReviewLoader key={releaseId} releaseId={releaseId} />
}
