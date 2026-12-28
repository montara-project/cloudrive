import {
  BusyLabel,
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { IconFolder } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { poolQueries } from '@/lib/api/queries/pools'

import { useGoogleAccounts } from '../drive/google-accounts'
import { Notice } from './pool-parts'

type Props = { wsId: string; disabled: boolean; pick: (folderId: string) => void }

/** Shared folders Google reports for one connected account. */
export function PoolFolderPicker({ wsId, disabled, pick }: Props) {
  const google = useGoogleAccounts(wsId)
  const [account, setAccount] = useState('')
  const folders = useInfiniteQuery(poolQueries.folders(wsId, account))
  const items = folders.data?.pages.flatMap((page) => page.data) ?? []
  if (google.loading) return <BusyLabel>Loading accounts…</BusyLabel>
  if (google.failed) return <p role="alert">Could not load Google accounts.</p>
  if (!google.accounts.length)
    return <p>Connect a Google Drive account in Storage before creating a pool.</p>
  return (
    <div className="space-y-2">
      <Select value={account} onValueChange={setAccount}>
        <SelectTrigger aria-label="Browse shared folders in" className="h-10 min-w-0">
          <span className="min-w-0 truncate">
            <SelectValue placeholder="Or browse shared folders by account" />
          </span>
        </SelectTrigger>
        <SelectContent className="max-w-[90vw]">
          {google.accounts.map((a) => (
            <SelectItem key={a.id} value={a.id}>
              <span className="wrap-anywhere">{google.names.get(a.id) ?? a.display_name}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {account && (
        <div className="max-h-52 overflow-y-auto rounded-lg border">
          {items.map((folder) => (
            <button
              key={folder.folder_id}
              type="button"
              disabled={disabled}
              onClick={() => pick(folder.folder_id)}
              className="flex min-h-11 w-full cursor-pointer items-center gap-2 border-b px-3 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent disabled:opacity-60"
            >
              <IconFolder className="size-4 shrink-0 text-primary" />
              <span className="min-w-0 wrap-anywhere">
                {folder.name}
                <span className="block text-xs text-muted-foreground">
                  {folder.owned_by_me
                    ? 'Owned by this account'
                    : `Shared by ${folder.owner?.email || folder.owner?.name || 'another account'}`}
                </span>
              </span>
            </button>
          ))}
          <div className="p-2 text-sm">
            {folders.isFetching ? (
              <BusyLabel>Loading folders…</BusyLabel>
            ) : folders.isError ? (
              <Notice error={folders.error} retry={() => void folders.refetch()} />
            ) : folders.hasNextPage ? (
              <Button type="button" variant="ghost" onClick={() => void folders.fetchNextPage()}>
                Load more
              </Button>
            ) : (
              !items.length && 'No shared folders found. Share a folder in Google Drive first.'
            )}
          </div>
        </div>
      )}
    </div>
  )
}
