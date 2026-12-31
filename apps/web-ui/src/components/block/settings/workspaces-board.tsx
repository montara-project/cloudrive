import { Button, LoadingRows } from '@cloudrive/shared/ui'
import { IconPlus } from '@tabler/icons-react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { PageEmpty } from '@/components/block/common/page-status'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { NewWorkspace, primary } from './workspaces-dialogs'
import { WorkspaceDetails } from './workspaces-inside'
import { capacityUnit, capacityLabel } from './workspaces-parts'
import { columns, WorkspaceRow } from './workspaces-tile'

export default function WorkspacesBoard() {
  const {
    organization,
    workspaces: available,
    wsId,
    orgId,
    selectWorkspace,
    isLoading,
  } = useWorkspaceContext()
  const { data: session } = useSession()
  const orgMembers = useQuery(queries.organizations.members.all(orgId))
  const role =
    !orgMembers.isError && orgMembers.data?.data.find((m) => m.user_id === session?.user.id)?.role
  const manage = role === 'owner' || role === 'admin'
  const workspaces = [...available].sort(
    (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)
  )
  const summaries = useQueries({
    queries: workspaces.map((w) => queries.storageAccounts.summary(w.id)),
  })
  const members = useQueries({
    queries: workspaces.map((w) => queries.workspaces.members.all(w.id)),
  })
  const [review, setReview] = useState<string>()
  const [creating, setCreating] = useState(false)
  const selected = workspaces.find((w) => w.id === review) ?? workspaces.find((w) => w.id === wsId)
  const unit = capacityUnit(Math.max(0, ...summaries.map((s) => s.data?.quota.total_bytes ?? 0)))
  if (isLoading) return <LoadingRows count={3} label="Loading workspaces…" />
  if (!organization) return <p>Create an organization first to manage workspaces.</p>
  return (
    <div className="@container font-nunito text-[15px] font-semibold text-[#14243d] [--muted-foreground:#465f7c] [--border:#dfe8f2] [--primary:#006dc5] dark:text-foreground dark:[--muted-foreground:#afc1db] dark:[--border:#304158] dark:[--primary:#9addff]">
      <div className="mx-auto max-w-[1140px] pt-2 pb-3 wrap-anywhere md:pt-[22px]">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[30px] leading-[42px] font-black tracking-tight max-sm:text-2xl">
              Workspaces
            </h1>
            <p className="mt-[5px] text-[15.5px] leading-[22px] text-muted-foreground">
              Select a workspace to review access and storage. Switch to browse its files.
            </p>
          </div>
          {manage && (
            <Button className={primary} onClick={() => setCreating(true)}>
              <IconPlus />
              New workspace
            </Button>
          )}
        </header>
        <div className="mt-8 mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-3 text-xl font-extrabold">
            {organization.name}
            <span className="rounded-lg bg-[#edf3fa] px-2 py-0.5 text-sm text-muted-foreground dark:bg-muted">
              {workspaces.length}
            </span>
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="size-3 rounded-[2px] bg-[#208ce6]" />
            Used
            <span className="ml-1 size-3 rounded-[2px] bg-[#deebf8] dark:bg-slate-700" />
            Free<span className="ml-1 border-l pl-3">1 square = {capacityLabel(unit)}</span>
          </div>
        </div>
        {workspaces.length ? (
          <div className="overflow-hidden rounded-[14px] border">
            <div
              className={
                columns +
                ' hidden h-11 border-b bg-[#f6f9fc] text-sm font-extrabold text-muted-foreground @min-[900px]:grid dark:bg-muted'
              }
            >
              <span>Workspace</span>
              <span>Members</span>
              <span>Storage capacity</span>
              <span>Used / total</span>
            </div>
            <ul className="divide-y" aria-label="Workspaces">
              {workspaces.map((w, i) => (
                <WorkspaceRow
                  key={w.id}
                  name={w.name}
                  selected={w === selected}
                  current={w.id === wsId}
                  unit={unit}
                  count={members[i].data?.data.length}
                  summary={summaries[i].data}
                  failed={summaries[i].isError}
                  onSelect={() => setReview(w.id)}
                  onSwitch={() => {
                    setReview(w.id)
                    selectWorkspace(w.id)
                  }}
                />
              ))}
            </ul>
          </div>
        ) : (
          <PageEmpty message={`No workspaces in ${organization.name} yet.`} size="section" />
        )}
        {selected && (
          <WorkspaceDetails
            key={selected.id}
            workspace={selected}
            organization={organization.name}
            current={selected.id === wsId}
            user={session?.user}
            manage={manage}
            members={members[workspaces.indexOf(selected)]}
          />
        )}
        {creating && manage && (
          <NewWorkspace
            key={orgId}
            orgId={orgId}
            organization={organization.name}
            close={() => setCreating(false)}
            created={setReview}
          />
        )}
      </div>
    </div>
  )
}
