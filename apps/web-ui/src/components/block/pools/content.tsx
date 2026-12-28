import {
  BusyLabel,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@cloudrive/shared/ui'
import { IconDatabase, IconPlus } from '@tabler/icons-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { parseAsString, useQueryStates } from 'nuqs'
import { useCallback, useEffect, useMemo, useState } from 'react'

import type { PoolSuggestion } from '@/lib/api/models/pools'

import PageHeader from '@/components/layout/page-header'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { poolQueries, poolSuggestionsKey } from '@/lib/api/queries/pools'

import { PoolCreate } from './pool-create'
import { PoolDetail } from './pool-detail'
import { PoolHistory } from './pool-history'
import { Capacity, HealthBadge, isDenied, Notice } from './pool-parts'
import { isPending } from './pool-queue'
import { PoolSuggestions } from './pool-suggestions'
import { PoolUploads, usePoolUploads } from './pool-uploads'

export default function PoolsContent() {
  const { wsId, isLoading } = useWorkspaceContext()
  return (
    <div className="@container flex min-w-0 flex-col gap-5 text-sm">
      {wsId ? (
        <Pools key={wsId} wsId={wsId} />
      ) : (
        <>
          <PageHeader title="Storage Pools" />
          <p>{isLoading ? 'Loading workspace…' : 'Select a workspace to see its pools.'}</p>
        </>
      )}
    </div>
  )
}

function Pools({ wsId }: { wsId: string }) {
  const client = useQueryClient()
  const session = useSession()
  const userId = session.data?.user.id ?? ''
  const [{ pool }, navigate] = useQueryStates(
    { pool: parseAsString, view: parseAsString, folder: parseAsString },
    { history: 'push' }
  )
  const [creating, setCreating] = useState<{ candidate?: PoolSuggestion }>()
  const [suggestionsDenied, setSuggestionsDenied] = useState(false)
  const { jobs, queue } = usePoolUploads(wsId)
  const show = (id: string | null) => void navigate({ pool: id, view: null, folder: null })
  const list = useQuery({ ...poolQueries.list(wsId), enabled: !pool })
  const refetchList = list.refetch
  const denied = isDenied(list.error)
  useEffect(() => {
    if (denied) client.removeQueries({ queryKey: poolSuggestionsKey(wsId) })
  }, [client, denied, wsId])
  const handleSuggestionsDenied = useCallback(() => {
    setSuggestionsDenied(true)
    client.removeQueries({ queryKey: poolSuggestionsKey(wsId) })
    void refetchList()
  }, [client, refetchList, wsId])
  const existingFolderIds = useMemo(
    () => new Set((list.data ?? []).map((item) => item.folder_id)),
    [list.data]
  )
  const add = (
    <Button variant="primary" onClick={() => setCreating({})}>
      <IconPlus />
      New pool
    </Button>
  )
  return (
    <>
      <PageHeader
        title="Storage Pools"
        description="Use one shared Google Drive folder across several accounts."
        actions={!pool && !!list.data?.length && !denied && add}
      />
      <PoolUploads jobs={jobs} queue={queue} />
      {pool ? (
        <PoolDetail
          key={pool}
          wsId={wsId}
          poolId={pool}
          busy={jobs.some(
            (job) => job.poolId === pool && (isPending(job) || job.state === 'interrupted')
          )}
          back={() => show(null)}
          upload={(files, target) => void queue.add(files, target)}
        />
      ) : list.isPending ? (
        <BusyLabel>Loading pools…</BusyLabel>
      ) : list.isError ? (
        <Notice error={list.error} retry={() => void list.refetch()} />
      ) : list.data.length ? (
        <ul className="grid gap-3 @2xl:grid-cols-2">
          {list.data.map((item) => (
            <li key={item.id} data-pool-id={item.id} className="min-w-0">
              <button
                type="button"
                onClick={() => show(item.id)}
                className="h-full w-full cursor-pointer space-y-3 rounded-2xl border bg-card p-4 text-left transition-colors hover:bg-accent/40 focus-visible:ring-2"
              >
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 text-base font-semibold wrap-anywhere">{item.name}</span>
                  <HealthBadge health={item.health} />
                </span>
                <span className="block text-xs text-muted-foreground wrap-anywhere">
                  {item.folder_name} · {item.members.length}{' '}
                  {item.members.length === 1 ? 'account' : 'accounts'}
                </span>
                <Capacity value={item.capacity} label={`Storage used by ${item.name}`} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty className="rounded-2xl border border-dashed max-md:p-5">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <IconDatabase />
            </EmptyMedia>
            <EmptyTitle>No storage pools yet</EmptyTitle>
            <EmptyDescription>
              Share a Google Drive folder with your other connected accounts as Editor, then add it
              here.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{add}</EmptyContent>
        </Empty>
      )}
      {!pool && list.isSuccess && !denied && userId && (
        suggestionsDenied ? (
          <p role="alert" className="text-xs text-muted-foreground">
            Only organization owners and admins can scan for shared folders.
          </p>
        ) : (
          <PoolSuggestions
            wsId={wsId}
            userId={userId}
            existingFolderIds={existingFolderIds}
            onReview={(candidate) => setCreating({ candidate })}
            onDenied={handleSuggestionsDenied}
          />
        )
      )}
      {!pool && list.isSuccess && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Recent activity</h2>
          <PoolHistory wsId={wsId} />
        </section>
      )}
      {creating && (
        <PoolCreate
          key={creating.candidate?.folder_id ?? 'manual'}
          wsId={wsId}
          initialCandidate={creating.candidate}
          close={() => setCreating(undefined)}
          created={(created) => {
            setCreating(undefined)
            show(created.id)
          }}
        />
      )}
    </>
  )
}
