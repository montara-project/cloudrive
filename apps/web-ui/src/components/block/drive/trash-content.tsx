import { Button } from '@cloudrive/shared/ui'
import { IconInfoCircle, IconPlus, IconRefresh } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import googleDrive from '@/assets/googleDrive.svg'
import { PageEmpty, PageError } from '@/components/block/common/page-status'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { formatRelTime } from '../settings/s3-parts'
import { ConnectionDialog } from '../storage/connection-dialog'
import { Multi } from './drive-filters'
import { useGoogleAccounts } from './google-accounts'
import { TrashPageSkeleton } from './trash-display'
import TrashItems, { useTrash } from './trash-items'

const logo = <img alt="" src={googleDrive} width="19" className="shrink-0" />
const title = (
  <h1 className="text-[28px] leading-10 font-black tracking-tight max-sm:text-2xl">Trash</h1>
)
const primary = 'rounded-full bg-[#0078d4] font-bold text-white hover:bg-[#0069bf]'
export default function TrashContent() {
  const { wsId, isLoading } = useWorkspaceContext()
  const google = useGoogleAccounts(wsId)
  const client = useQueryClient()
  const [filter, choose] = useState('')
  const picked = google.accounts.filter((a) => filter.split(',').includes(a.id))
  const accounts = picked.length ? picked : google.accounts
  const listing = useTrash(
    wsId,
    accounts.map((a) => a.id)
  )
  function refresh() {
    void client.invalidateQueries({ queryKey: ['storage/accounts', wsId] })
    void client.invalidateQueries({ queryKey: ['providers'] })
    if (accounts.length) void listing.refetch()
  }
  return (
    <div className="@container flex min-w-0 flex-1 flex-col gap-3 font-nunito text-sm text-[#14243C] [--muted-foreground:#465f7c] [--primary:#0078d4] dark:text-foreground dark:[--muted-foreground:#d1dbea] dark:[--primary:#9addff] lg:mx-6 lg:mt-1">
      <div className="flex items-center gap-3">
        {title}
        {google.accounts.length > 1 && (
          <Multi
            inline
            label="accounts"
            names={google.names}
            options={
              new Map(
                google.accounts.map((a) => [
                  a.id,
                  <span key={a.id} className="flex min-w-0 items-center gap-2">
                    {logo}
                    <span className="truncate">{google.names.get(a.id)}</span>
                  </span>,
                ])
              )
            }
            value={picked.map((a) => a.id).join()}
            change={choose}
          />
        )}
        {(accounts.length > 0 || google.failed) && (
          <>
            <span className="ml-auto text-[13px] text-muted-foreground max-sm:hidden">
              {!!listing.dataUpdatedAt &&
                'Updated ' + formatRelTime(new Date(listing.dataUpdatedAt).toISOString())}
            </span>
            <Button
              variant="outline"
              disabled={listing.isFetching}
              onClick={refresh}
              className="rounded-xl border-border shadow-none max-sm:ml-auto"
            >
              <IconRefresh className={listing.isFetching ? 'animate-spin' : ''} />
              Refresh
            </Button>
          </>
        )}
      </div>
      {isLoading || google.loading ? (
        <TrashPageSkeleton label="Loading accounts…" />
      ) : !wsId ? (
        <PageEmpty message="No workspace selected" />
      ) : google.failed ? (
        <PageError message="Could not load Google accounts." retry={refresh} />
      ) : !accounts.length ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-12 text-center lg:pb-[13vh]">
          <span className="grid size-20 place-items-center rounded-3xl bg-blue-50 dark:bg-blue-950">
            <img src={googleDrive} width="42" alt="" />
          </span>
          <h2 className="text-[25px] leading-tight font-black">No active Google Drive accounts</h2>
          <p className="max-w-[530px] text-base text-muted-foreground">
            Connect Google Drive to review and restore deleted files. Items deleted from other
            providers can’t be recovered in Cloudrive.
          </p>
          {google.canConnect && (
            <ConnectionDialog wsId={wsId}>
              <Button className={primary + ' mt-3 h-11 px-5'}>
                <IconPlus />
                Connect Google Drive
              </Button>
            </ConnectionDialog>
          )}
        </div>
      ) : (
        <>
          <p className="flex items-center gap-2 rounded-xl bg-[#f1f7fe] px-4 py-3 text-[#244d7b] dark:bg-blue-950 dark:text-blue-100">
            <IconInfoCircle className="shrink-0 text-primary" size={18} />
            Only Google Drive items appear in Trash. Cloudrive permanently deletes items from other
            storage providers.
          </p>
          <TrashItems key={wsId} accounts={accounts} listing={listing} />
        </>
      )}
    </div>
  )
}
