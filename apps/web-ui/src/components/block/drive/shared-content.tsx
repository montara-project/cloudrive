import { hrefToLocation } from '@cloudrive/shared/lib'
import { Button, LoadingRows, Tabs, TabsContent, TabsList, TabsTrigger } from '@cloudrive/shared/ui'
import {
  IconFolderShare,
  IconServer,
  IconInfoCircle,
  IconRefresh,
  IconPlus,
  IconUsers,
} from '@tabler/icons-react'
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useQueryState } from 'nuqs'

import { PageEmpty, PageError } from '@/components/block/common/page-status'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { formatRelTime } from '../settings/s3-parts'
import { ConnectionDialog } from '../storage/connection-dialog'
import { SharedDrives703, useAccessRole703 } from './access703-drives'
import { useGoogleAccounts } from './google-accounts'
import { GoogleAccount, primaryButton, SharedEmpty } from './shared-controls'
import { SharedItems } from './shared-items'
import { ManageMembers, SharedMembers } from './shared-members'

const tabs = [
  {
    key: 'members',
    title: 'Workspace members',
    icon: IconUsers,
    hint: 'Organization membership can also grant Drive access.',
  },
  {
    key: 'shared',
    title: 'Shared with me',
    icon: IconFolderShare,
    hint: 'Items shared with your connected Google accounts.',
  },
  {
    key: 'drives',
    title: 'Shared drives',
    icon: IconServer,
    hint: 'From connected Google Workspace accounts.',
  },
]

function Refresh({ wsId, drives }: { wsId: string; drives: boolean }) {
  const client = useQueryClient()
  const filter = {
    queryKey: ['drive', wsId, drives ? 'access703' : 'shared-google'],
    type: 'active' as const,
  }
  const busy = useIsFetching(filter)
  const updated = client
    .getQueryCache()
    .findAll(filter)
    .find((q) => q.state.status === 'success')?.state.dataUpdatedAt
  return (
    <div className="flex items-center gap-3">
      {updated && !busy ? (
        <span className="text-[13px] text-muted-foreground max-sm:hidden">
          Updated {formatRelTime(new Date(updated).toISOString())}
        </span>
      ) : null}
      <Button
        variant="outline"
        className="h-[38px] border-border shadow-none rounded-[10px] font-bold max-md:h-11"
        disabled={!!busy}
        onClick={() => {
          void client.invalidateQueries(filter)
          void client.invalidateQueries({ queryKey: ['storage/accounts', wsId] })
          void client.invalidateQueries({
            queryKey: queries.providers.list({ offset: 0, limit: 100 }).queryKey,
          })
        }}
      >
        <IconRefresh className={busy ? 'animate-spin' : ''} />
        Refresh
      </Button>
    </div>
  )
}

function GoogleShares({ drives, editable }: { drives: boolean; editable: boolean }) {
  const { orgId, wsId } = useWorkspaceContext()
  const google = useGoogleAccounts(wsId)
  if (google.failed)
    return <PageError message="Could not load Google accounts. Refresh to try again." />
  if (google.loading) return <LoadingRows label="Loading accounts…" count={3} />
  if (!google.accounts.length) {
    const connect = google.canConnect && !google.hasConnection
    const description = drives
      ? 'Connect a Google Workspace account to open team drives and explore their folders.'
      : 'Connect Google Drive to find shared files and folders across your accounts in one place.'
    return (
      <SharedEmpty
        icon={drives ? IconServer : IconFolderShare}
        title={drives ? 'Browse shared drives' : 'See files shared with you'}
        description={
          !editable
            ? 'Ask an organization admin to set up Google Drive for this workspace.'
            : connect
              ? description
              : 'Google Drive is unavailable in this workspace. Check the connection in Storage Manager.'
        }
      >
        {editable &&
          (connect ? (
            <ConnectionDialog wsId={wsId}>
              <Button className={primaryButton}>
                <IconPlus />
                Connect Google Drive
              </Button>
            </ConnectionDialog>
          ) : (
            <Button asChild className={primaryButton}>
              <Link
                {...hrefToLocation('/storage?' + new URLSearchParams({ org: orgId, ws: wsId }))}
              >
                Open Storage Manager
              </Link>
            </Button>
          ))}
      </SharedEmpty>
    )
  }
  return drives ? (
    <SharedDrives703 wsId={wsId} google={google} />
  ) : (
    <SharedItems wsId={wsId} google={google} />
  )
}

export default function SharedContent() {
  const [tab, setTab] = useQueryState('tab')
  const active = tabs.find((t) => t.key === tab) ?? tabs[0]
  const { wsId, workspace } = useWorkspaceContext()
  const { data: session } = useSession()
  const { editable } = useAccessRole703()
  const members = useQuery(queries.workspaces.members.all(wsId))
  const canManage =
    editable || members.data?.data.some((m) => m.user_id === session?.user.id && m.role === 'admin')
  if (!wsId)
    return (
      <div>
        <h1 className="text-2xl font-black">Shared</h1>
        <PageEmpty message="Pick a workspace in the sidebar to see its members." />
      </div>
    )
  return (
    <Tabs
      key={wsId}
      value={active.key}
      onValueChange={(v) => void setTab(v === 'members' ? null : v)}
      className="@container flex min-w-0 flex-1 flex-col gap-3 font-nunito text-sm text-[#14243c] [--muted-foreground:#465f7c] [--primary:#0078d4] dark:text-foreground dark:[--muted-foreground:#d1dbea] dark:[--primary:#9addff] lg:mx-6 lg:mt-1 lg:-mb-1"
    >
      <header className="flex min-h-10 flex-wrap items-center justify-between gap-2">
        <h1 className="text-[28px] font-black tracking-tight leading-10 max-sm:text-2xl">Shared</h1>
        {active.key === 'members' ? (
          canManage && !!members.data?.data.length && <ManageMembers wsId={wsId} />
        ) : (
          <Refresh wsId={wsId} drives={active.key === 'drives'} />
        )}
      </header>
      <div className="flex flex-wrap items-center justify-between gap-x-3 border-b">
        <TabsList
          variant="line"
          aria-label="Shared"
          className="min-w-0 -mb-px gap-8 border-0 @max-[36rem]:w-full @max-[36rem]:gap-2"
        >
          {tabs.map(({ key, title, icon: Icon }) => (
            <TabsTrigger
              value={key}
              key={key}
              className="flex items-center justify-center gap-2 min-h-[46px] px-0 text-[15px] font-extrabold focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring @max-[36rem]:min-w-0 @max-[36rem]:flex-1 @max-[36rem]:whitespace-normal @max-[36rem]:text-[13px]"
            >
              <Icon className="size-[17px] @max-[36rem]:hidden" />
              {title}
            </TabsTrigger>
          ))}
        </TabsList>
        <p className="flex items-center gap-2 text-[13px] text-muted-foreground @max-[60rem]:hidden">
          {active.key === 'members' ? <IconInfoCircle className="size-4" /> : <GoogleAccount />}
          {active.hint}
        </p>
      </div>
      {tabs.map(({ key }) => (
        <TabsContent
          key={key}
          value={key}
          className="mt-0 min-w-0 flex-1 data-[state=active]:flex flex-col gap-3"
        >
          {key === 'members' ? (
            members.isError ? (
              <PageError
                message="Could not load workspace members."
                retry={() => void members.refetch()}
              />
            ) : !members.data ? (
              <LoadingRows label="Loading members…" count={5} />
            ) : (
              <SharedMembers
                members={members.data.data}
                wsId={wsId}
                workspace={workspace?.name ?? 'this workspace'}
                canManage={!!canManage}
              />
            )
          ) : (
            <GoogleShares editable={editable} drives={key === 'drives'} />
          )}
        </TabsContent>
      ))}
    </Tabs>
  )
}
