import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { IconFolder, IconFile, IconArrowLeft } from '@tabler/icons-react'
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Entry703, Scope703 } from '@/lib/api/dtos/access703'

import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { accessQueries703 } from '@/lib/api/queries/access703'

import { AccessButton703 } from './access703'
import { Name703 } from './access703-forms'

export function useAccessRole703() {
  const { orgId } = useWorkspaceContext()
  const session = useSession()
  const members = useQuery(queries.organizations.members.list(orgId, { limit: 100 }))
  const role = members.data?.data.find((m) => m.user_id === session.data?.user.id)?.role
  return { owner: role === 'owner', editable: role === 'admin' || role === 'owner' }
}
export function SharedDrives703(scope: Scope703) {
  const { owner, editable } = useAccessRole703()
  const [trail, set] = useState<Entry703[]>([])
  const current = trail.at(-1)
  const list = useInfiniteQuery(accessQueries703.list(scope, current?.id))
  const create = useMutation(accessQueries703.change(scope))
  const entries = list.data?.pages.flatMap((p) => p.files ?? p.drives ?? []) ?? []
  return (
    <div className="space-y-3 rounded-xl border p-3 text-sm wrap-anywhere">
      {current ? (
        <div className="flex items-center flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => set(trail.slice(0, -1))}>
            <IconArrowLeft />
            Back
          </Button>
          <p className="min-w-0 flex-1">{trail.map((t) => t.name).join(' / ')}</p>
          {editable && <AccessButton703 {...scope} id={current.id} />}
        </div>
      ) : (
        owner && (
          <fieldset disabled={create.isPending}>
            <Name703
              label="Create shared drive"
              submit={(name) => {
                if (
                  !create.isPending &&
                  window.confirm('Create shared drive “' + name + '” in this Google account?')
                )
                  create.mutate(
                    { action: 'createDrive', name, confirm: name },
                    {
                      onSuccess: () => toast.success('Shared drive created'),
                      onError: () =>
                        toast.error(
                          'Could not confirm creation. Check your Google Workspace policy and refresh before retrying.'
                        ),
                    }
                  )
              }}
            />
            {create.isPending && <BusyLabel>Creating drive…</BusyLabel>}
          </fieldset>
        )
      )}
      {list.isLoading && <BusyLabel>Loading shared drives…</BusyLabel>}
      {list.isError && (
        <p role="alert">Could not load shared drives. Check Google Workspace permissions.</p>
      )}
      {list.data?.pages.some((p) => p.incompleteSearch) && (
        <p role="alert">Google returned incomplete results.</p>
      )}
      {list.isSuccess && !entries.length && !list.hasNextPage && (
        <p>{current ? 'This folder is empty.' : 'No shared drives.'}</p>
      )}
      <ul className="divide-y">
        {entries.map((entry) => {
          const folder = !current || entry.mimeType === 'application/vnd.google-apps.folder'
          return (
            <li key={entry.id} className="flex flex-wrap gap-2 items-center py-2">
              {folder ? <IconFolder size={18} /> : <IconFile size={18} />}
              {folder ? (
                <button
                  className="flex-1 text-left hover:underline min-w-0"
                  onClick={() => set([...trail, entry])}
                >
                  {entry.name}
                </button>
              ) : (
                <a
                  className="flex-1 underline min-w-0"
                  href={'https://drive.google.com/open?id=' + encodeURIComponent(entry.id)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {entry.name}
                </a>
              )}
              {editable && <AccessButton703 {...scope} id={entry.id} />}
            </li>
          )
        })}
      </ul>
      {list.hasNextPage && (
        <Button
          variant="outline"
          disabled={list.isFetching}
          onClick={() => void list.fetchNextPage()}
        >
          {list.isFetchingNextPage ? <BusyLabel>Loading…</BusyLabel> : 'Load more'}
        </Button>
      )}
    </div>
  )
}
