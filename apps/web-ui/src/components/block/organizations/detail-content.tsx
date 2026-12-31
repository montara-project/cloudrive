import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@cloudrive/shared/ui'
import { IconArrowLeft, IconTrash } from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'

import SessionLoading from '@/components/block/auth/session-loading'
import PageHeader, {
  destructivePill,
  lineTab,
  lineTabs,
  outlinePill,
  pageShell,
} from '@/components/layout/page-header'
import { queries } from '@/lib/api/queries'

import InvitationsTab from './invitations-tab'
import MembersTab from './members-tab'
import WorkspacesTab from './workspaces-tab'

export default function OrganizationDetailContent({ orgId }: { orgId: string }) {
  const navigate = useNavigate()

  const { data: org, isLoading, isError } = useQuery(queries.organizations.get({ id: orgId }))
  const del = useMutation(queries.organizations.delete())
  const [deleting, setDeleting] = useState(false)

  if (isLoading) {
    return (
      <div className={pageShell}>
        <PageHeader title="Organization" />
        <SessionLoading className="static py-20" message="Loading details…" />
      </div>
    )
  }

  if (isError || !org?.data) {
    return (
      <div className={pageShell}>
        <PageHeader title="Organization" />
        <div className="flex flex-col items-center gap-3 py-20 text-center">
          <p className="text-muted-foreground">Organization not found or unavailable.</p>
          <Button
            variant="outline"
            className={outlinePill}
            onClick={() => navigate({ to: '/settings/organizations' })}
          >
            <IconArrowLeft className="size-4" /> Back to organizations
          </Button>
        </div>
      </div>
    )
  }

  const header = (
    <PageHeader
      title={org.data.name}
      description={<>@{org.data.slug}</>}
      actions={
        <>
          <Button variant="ghost" size="icon" className="size-8" asChild>
            <Link aria-label="Back to organizations" to="/settings/organizations">
              <IconArrowLeft className="size-4" />
            </Link>
          </Button>

          <Button
            variant="destructive"
            className={destructivePill}
            onClick={() => setDeleting(true)}
          >
            <IconTrash className="size-4" /> Delete
          </Button>
        </>
      }
    />
  )

  return (
    <div className={pageShell}>
      {header}

      <Tabs defaultValue="workspaces" className="min-w-0">
        <TabsList variant="line" size="sm" className={lineTabs}>
          <TabsTrigger value="workspaces" className={lineTab}>
            Workspaces
          </TabsTrigger>
          <TabsTrigger value="members" className={lineTab}>
            Members
          </TabsTrigger>
          <TabsTrigger value="invitations" className={lineTab}>
            Invitations
          </TabsTrigger>
        </TabsList>
        <TabsContent value="workspaces">
          <WorkspacesTab orgId={orgId} />
        </TabsContent>
        <TabsContent value="members">
          <MembersTab orgId={orgId} />
        </TabsContent>
        <TabsContent value="invitations">
          <InvitationsTab orgId={orgId} />
        </TabsContent>
      </Tabs>

      <SimpleAlertDialog
        open={deleting}
        onOpenChange={setDeleting}
        title="Delete organization"
        description={`Delete "${org.data.name}"? Its workspaces and storage accounts will be removed. This cannot be undone.`}
        confirmText="Delete"
        onConfirm={async () => {
          try {
            await del.mutateAsync(orgId)
            toast.success('Organization deleted')
            navigate({ to: '/settings/organizations' })
          } catch (error) {
            toastAxiosError(error)
          }
        }}
      />
    </div>
  )
}
