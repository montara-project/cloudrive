import { Avatar, AvatarFallback, AvatarImage } from '@cloudrive/shared/ui'
import { Card, CardContent } from '@cloudrive/shared/ui'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@cloudrive/shared/ui'
import { Skeleton } from '@cloudrive/shared/ui'
import { IconUsers } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import PageHeader from '@/components/layout/page-header'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  member: 'Member',
  viewer: 'Viewer',
}

export default function SharedContent() {
  const { wsId, workspace } = useWorkspaceContext()
  const { data: session } = useSession()

  const membersQuery = useQuery(queries.workspaces.members.list(wsId, { limit: 100 }))
  const members = useMemo(() => membersQuery.data?.data ?? [], [membersQuery.data])

  const header = (
    <PageHeader
      title="Workspace members"
      description={
        <>
          Members and roles in {workspace?.name ?? 'this workspace'}. Shared files are unavailable.
          Organization membership can also grant Drive access.
        </>
      }
      leading={
        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <IconUsers className="size-5.5" />
        </div>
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
              <Card key={member.id} className="rounded-2xl">
                <CardContent className="flex items-center gap-3">
                  <Avatar className="size-10 rounded-xl">
                    <AvatarImage src={isCurrentUser ? session?.user.image : undefined} alt={role} />
                    <AvatarFallback className="rounded-xl">
                      {(isCurrentUser
                        ? (session?.user.first_name?.[0] ?? session?.user.email[0])
                        : member.user_id[0]
                      )?.toUpperCase() ?? 'U'}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {isCurrentUser ? `You (${session?.user.email})` : `Member ${member.user_id}`}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{role}</p>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
