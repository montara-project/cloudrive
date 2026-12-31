import { Button } from '@cloudrive/shared/ui'
import { IconRefresh } from '@tabler/icons-react'

import { useIndexStorage } from '@/lib/api/queries/sync'

import { StorageView, Trend } from './index-storage-view'
import { Timestamp } from './timestamp'

export default function IndexStorage({ wsId }: { wsId: string }) {
  const { storage, measure } = useIndexStorage(wsId)
  const latest = storage.data?.at(-1)
  return (
    <section
      aria-labelledby="index-storage"
      className="grid gap-6 rounded-[14px] border p-4 @lg:p-[22px] @min-[980px]:grid-cols-[1.2fr_1fr]"
    >
      <div className="space-y-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="index-storage" className="text-xl font-extrabold">
            Index storage
          </h2>
          {latest && (
            <span className="text-sm text-muted-foreground">
              Measured at <Timestamp value={latest.measured_at} />
            </span>
          )}
          <Button
            className="ml-auto h-9 rounded-full font-extrabold shadow-none max-md:h-11"
            variant="outline"
            disabled={measure.isPending}
            onClick={() => measure.mutate()}
          >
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
      </div>
      {latest && <Trend samples={storage.data!} />}
    </section>
  )
}
