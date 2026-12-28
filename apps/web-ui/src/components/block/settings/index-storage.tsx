import { Button } from '@cloudrive/shared/ui'
import { IconRefresh } from '@tabler/icons-react'

import { useIndexStorage } from '@/lib/api/queries/sync'

import { StorageView } from './index-storage-view'

export default function IndexStorage({ wsId }: { wsId: string }) {
  const { storage, measure } = useIndexStorage(wsId)
  return (
    <section aria-labelledby="index-storage" className="space-y-3 rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="index-storage" className="text-lg font-semibold">
          Index storage
        </h2>
        <Button variant="outline" disabled={measure.isPending} onClick={() => measure.mutate()}>
          <IconRefresh />
          {measure.isPending ? 'Measuring…' : 'Measure now'}
        </Button>
      </div>
      {measure.isError && (
        <p role="alert">Could not measure index storage. Try again in a minute.</p>
      )}
      {storage.data ? (
        <StorageView samples={storage.data} />
      ) : storage.isError ? (
        <div role="alert">
          Index storage unavailable.{' '}
          <Button variant="outline" onClick={() => void storage.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <p>Loading index storage…</p>
      )}
    </section>
  )
}
