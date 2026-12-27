import { LoadingRows, BusyLabel, Avatar, AvatarFallback, AvatarImage } from '@cloudrive/shared/ui'
import { Card, CardContent } from '@cloudrive/shared/ui'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@cloudrive/shared/ui'
import { Tabs, TabsList, TabsTrigger, TabsContent, Button, Skeleton } from '@cloudrive/shared/ui'
import { IconUsers, IconFolder, IconFile } from '@tabler/icons-react'
import { useQuery, useInfiniteQuery } from '@tanstack/react-query'
import { useQueryState } from 'nuqs'
import { useMemo } from 'react'

import { AccountIdentity } from '@/components/layout/account-identity'
import PageHeader from '@/components/layout/page-header'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { AccessButton703 } from './access703'
import { SharedDrives703, useAccessRole703 } from './access703-drives'
import { GoogleAccountPage } from './google-account-page'
import { useGoogleAccounts } from './google-accounts'
import { GoogleReadLink } from './google-read-link'
import { ShortcutIcon } from './shortcut-icon'

function SharedItems({ wsId, account }: { wsId: string; account: string }) {
  const { editable } = useAccessRole703()
  const listing = useInfiniteQuery(queries.drive.metadata(wsId, account, 'shared'))
  const items = listing.data?.pages.flatMap((page) => page.data) ?? []
  return (
    <div className="space-y-3">
      {listing.isLoading && <LoadingRows label="Loading items…" count={3} />}
      {listing.isError && <p role="alert">Could not load shared files.</p>}
      {listing.data?.pages.some((p) => p.metadata.partial) && (
        <p role="alert">Google returned incomplete results.</p>
      )}
      {listing.isSuccess && !items.length && !listing.hasNextPage && (
        <p>No items shared with this account.</p>
      )}
      <ul className="@container divide-y rounded-xl bg-card">
        {items.map((item) => (
          <li
            className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-[12px] p-[12px] text-sm @sm:grid-cols-[auto_minmax(0,1fr)_auto]"
            key={item.id}
          >
            <ShortcutIcon shortcut={item.shortcut}>
              {item.type === 'folder' ? (
                <IconFolder className="size-5 shrink-0" />
              ) : (
                <IconFile className="size-5 shrink-0" />
              )}
            </ShortcutIcon>
            <div className="min-w-0 max-w-full flex-1">
              <GoogleReadLink entry={item} shared />
              {editable && item.id && (
                <AccessButton703 wsId={wsId} account={account} id={item.id} />
              )}
              <p className="wrap-anywhere text-xs text-muted-foreground">
                {item.owner || 'Unknown owner'}
              </p>
            </div>
            <time
              className="col-start-2 text-xs text-muted-foreground wrap-anywhere @sm:col-auto"
              dateTime={item.last_modified}
            >
              {new Date(item.last_modified).toLocaleDateString()}
            </time>
          </li>
        ))}
      </ul>
      {listing.hasNextPage && (
        <Button
          variant="outline"
          className="h-auto min-h-9 max-w-full whitespace-normal wrap-anywhere"
          disabled={listing.isFetchingNextPage}
          onClick={() => listing.fetchNextPage()}
        >
          {listing.isFetchingNextPage ? <BusyLabel>Loading…</BusyLabel> : 'Load more shared items'}
        </Button>
      )}
    </div>
  )
}

function SharedWithMe({ wsId, drives }: { wsId: string; drives?: boolean }) {
  const google = useGoogleAccounts(wsId)
  if (google.failed) return <p role="alert">Could not load Google accounts.</p>
  if (google.loading) return <LoadingRows label="Loading items…" count={3} />
  if (!google.accounts.length) return <p>No active Google Drive accounts.</p>
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        {drives
          ? 'Browse shared drives for each connected Google Workspace account.'
          : 'Items shared with each connected Google account.'}
      </p>
      <GoogleAccountPage key={wsId} google={google}>
        {(a) => {
          const root = a.settings?.root_folder_id
          return (
            <section key={a.id} className="space-y-2">
              <h2 className="font-medium wrap-anywhere">
                <AccountIdentity wrap name={google.names.get(a.id)!} slug="google_drive" />
              </h2>
              {root && root !== 'root' ? (
                <p className="text-sm text-muted-foreground">
                  Unavailable for accounts restricted to a folder.
                </p>
              ) : drives ? (
                <SharedDrives703 wsId={wsId} account={a.id} />
              ) : (
                <SharedItems wsId={wsId} account={a.id} />
              )}
            </section>
          )
        }}
      </GoogleAccountPage>
    </div>
  )
}

const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  member: 'Member',
  viewer: 'Viewer',
}

export default function SharedContent() {
  const [tab, setTab] = useQueryState('tab')
  const { wsId, workspace } = useWorkspaceContext()
  const { data: session } = useSession()

  const membersQuery = useQuery(queries.workspaces.members.list(wsId, { limit: 100 }))
  const members = useMemo(() => membersQuery.data?.data ?? [], [membersQuery.data])

  const header = (
    <PageHeader
      title="Shared"
      description={
        <>
          Workspace members and incoming Google Drive shares in{' '}
          {workspace?.name ?? 'this workspace'}. Organization membership can also grant Drive
          access.
        </>
      }
    />
  )

  if (!wsId) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <Empty className="rounded-2xl border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <IconUsers />
            </EmptyMedia>
            <EmptyTitle>No workspace selected</EmptyTitle>
            <EmptyDescription>Pick a workspace in the sidebar to see its members.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      {header}

      <Tabs
        value={tab === 'shared' || tab === 'drives' ? tab : 'members'}
        onValueChange={(value) => void setTab(value === 'members' ? null : value)}
      >
        <TabsList className="mb-4 h-auto max-w-full flex-wrap [&>button]:max-w-full [&>button]:whitespace-normal [&>button]:wrap-anywhere">
          <TabsTrigger value="members">Workspace members</TabsTrigger>
          <TabsTrigger value="shared">Shared with me</TabsTrigger>
          <TabsTrigger value="drives">Shared drives</TabsTrigger>
        </TabsList>
        <TabsContent value="drives">
          <SharedWithMe wsId={wsId} drives />
        </TabsContent>
        <TabsContent value="shared">
          <SharedWithMe wsId={wsId} />
        </TabsContent>
        <TabsContent value="members">
          {(membersQuery.data?.metadata?.total ?? 0) > members.length && (
            <p>
              Showing {members.length} of {membersQuery.data?.metadata?.total} members.
            </p>
          )}
          {membersQuery.isError ? (
            <p role="alert">Could not load workspace members.</p>
          ) : membersQuery.isLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 3 }, (_, index) => (
                <Skeleton key={index} className="h-20 rounded-2xl" />
              ))}
            </div>
          ) : members.length === 0 ? (
            <Empty className="rounded-2xl border border-dashed">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <IconUsers />
                </EmptyMedia>
                <EmptyTitle>No members listed</EmptyTitle>
                <EmptyDescription>
                  Add teammates to this workspace from Settings → Workspaces.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {members.map((member) => {
                const isCurrentUser = member.user_id === session?.user.id
                const role = ROLE_LABELS[member.role] ?? member.role

                return (
                  <Card key={member.id} className="@container rounded-2xl">
                    <CardContent className="flex flex-wrap items-center gap-3 @max-[15rem]:flex-col @max-[15rem]:items-start @max-[15rem]:px-[12px]">
                      <Avatar className="size-10 rounded-xl">
                        <AvatarImage
                          src={isCurrentUser ? session?.user.image : undefined}
                          alt={role}
                        />
                        <AvatarFallback className="rounded-xl">
                          {(isCurrentUser
                            ? (session?.user.first_name?.[0] ?? session?.user.email[0])
                            : member.user_id[0]
                          )?.toUpperCase() ?? 'U'}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 max-w-full flex-1">
                        <p className="font-medium wrap-anywhere">
                          {isCurrentUser
                            ? `You (${session?.user.email})`
                            : `Member ${member.user_id}`}
                        </p>
                        <p className="wrap-anywhere text-xs text-muted-foreground">{role}</p>
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  )
}
