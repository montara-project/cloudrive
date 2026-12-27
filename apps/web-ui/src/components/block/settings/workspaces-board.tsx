import { toastAxiosError } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { IconPlus } from '@tabler/icons-react'
import { useMutation, useQueries, useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import PageHeader from '@/components/layout/page-header'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { AddWorkspaceForm } from '../workspaces/form'
/**
 * Settings — Workspaces (Redesign): every workspace drawn to scale as a
 * floor plan — one square is 1 GB of connected quota, filled squares are in
 * use. Sizes come from provider-reported quota per workspace (the API has
 * no workspace quota field); rooms without reportable quota render at their
 * member-count floor with an honest "no quota reported" note. Moving walls
 * has no backend (quota is the provider's), so it is shown as status, not a
 * fake slider.
 */
import { WorkspacesDialogs } from './workspaces-dialogs'
import { InsideRoom } from './workspaces-inside'
import { GB, toRoomUsage, type RoomUsage } from './workspaces-parts'
import { RoomTile } from './workspaces-tile'

export default function WorkspacesBoard() {
  const { organization, workspaces, wsId, orgId, selectWorkspace } = useWorkspaceContext()
  const { data: session } = useSession()
  const currentUserId = session?.user.id

  const providers = useQuery(queries.providers.list())
  const quotaIds = useMemo(() => {
    const set = new Set<string>()
    for (const p of providers.data?.data ?? []) {
      if (p.protocol === 'oauth2_cloud' || p.protocol === 'local' || p.capabilities?.quota === true)
        set.add(p.id)
    }
    return set
  }, [providers.data])

  // Per-workspace usage: accounts + quota fan-out (same shape as useStorageUsage,
  // but for every listed workspace, not just the selected one).
  const accountsQueries = useQueries({
    queries: workspaces.map((w) => queries.storageAccounts.list(w.id, { offset: 0, limit: 100 })),
  })
  const allAccounts = useMemo(
    () => accountsQueries.flatMap((q) => q.data?.data ?? []),
    [accountsQueries]
  )
  const quotaAccounts = useMemo(
    () => allAccounts.filter((a) => a.status === 'active' && quotaIds.has(a.provider_id)),
    [allAccounts, quotaIds]
  )
  const quotaQueries = useQueries({
    queries: quotaAccounts.map((a) => ({ ...queries.storageAccounts.quota(a.id), retry: false })),
  })
  const usageByWorkspace = useMemo(() => {
    const map = new Map<string, { used: number; total: number }>()
    const counted = new Set<string>()
    quotaQueries.forEach((q, i) => {
      const acct = quotaAccounts[i]
      const data = q.data
      if (!acct || !data || typeof data.total_bytes !== 'number' || data.total_bytes <= 0) return
      if (data.quota_group) {
        const key = acct.workspace_id + '/' + data.quota_group
        if (counted.has(key)) return
        counted.add(key)
      }
      const prev = map.get(acct.workspace_id) ?? { used: 0, total: 0 }
      prev.used += data.used_bytes ?? 0
      prev.total += data.total_bytes
      map.set(acct.workspace_id, prev)
    })
    return map
  }, [quotaQueries, quotaAccounts])

  const membersQueries = useQueries({
    queries: workspaces.map((w) => queries.workspaces.members.list(w.id, { limit: 100 })),
  })
  const membersByWorkspace = useMemo(() => {
    const map = new Map<string, Models.WorkspaceMember[]>()
    workspaces.forEach((w, i) => map.set(w.id, membersQueries[i]?.data?.data ?? []))
    return map
  }, [membersQueries, workspaces])

  const accountsByWorkspace = useMemo(() => {
    const map = new Map<string, Models.StorageAccount[]>()
    for (const a of allAccounts) {
      const list = map.get(a.workspace_id) ?? []
      list.push(a)
      map.set(a.workspace_id, list)
    }
    return map
  }, [allAccounts])

  const rooms: RoomUsage[] = workspaces.map((w) => {
    const usage = usageByWorkspace.get(w.id)
    return toRoomUsage(
      w,
      usage?.used ?? 0,
      usage?.total ?? GB,
      membersByWorkspace.get(w.id)?.length ?? null,
      w.id === wsId
    )
  })

  // Connected but room-less storage: accounts whose workspace has no quota reported.
  const orphanAccounts = allAccounts.filter(
    (a) => a.status === 'active' && !usageByWorkspace.has(a.workspace_id)
  )
  const unassignedLabel =
    orphanAccounts.length > 0
      ? `${orphanAccounts.length} connected ${orphanAccounts.length === 1 ? 'account' : 'accounts'} without a room yet`
      : 'All connected storage sits in a room'

  const [selectedWsId, setSelectedWsId] = useState<string | null>(null)
  const selectedRoom =
    rooms.find((r) => r.workspace.id === selectedWsId) ?? rooms.find((r) => r.isCurrent) ?? rooms[0]

  const [openAdd, setOpenAdd] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [newName, setNewName] = useState('')
  const [inviting, setInviting] = useState(false)
  const [inviteUserId, setInviteUserId] = useState('')
  const [inviteRole, setInviteRole] = useState<'admin' | 'member' | 'viewer'>('member')
  const [removingMember, setRemovingMember] = useState<Models.WorkspaceMember | null>(null)

  const updateWs = useMutation(queries.workspaces.update(selectedRoom?.workspace.id ?? ''))
  const addMember = useMutation(queries.workspaces.members.add(selectedRoom?.workspace.id ?? ''))
  const removeMember = useMutation(
    queries.workspaces.members.remove(selectedRoom?.workspace.id ?? '')
  )

  const selectedMembers = selectedRoom
    ? (membersByWorkspace.get(selectedRoom.workspace.id) ?? [])
    : []
  const selectedAccounts = selectedRoom
    ? (accountsByWorkspace.get(selectedRoom.workspace.id) ?? [])
    : []

  const handleRename = async () => {
    if (!selectedRoom || !newName.trim()) return
    try {
      await updateWs.mutateAsync({
        name: newName.trim(),
        slug: selectedRoom.workspace.slug,
        description: selectedRoom.workspace.description ?? '',
      })
      toast.success('Workspace renamed')
      setRenaming(false)
    } catch (error) {
      toastAxiosError(error)
    }
  }

  const handleInvite = async () => {
    if (!inviteUserId.trim()) return
    try {
      await addMember.mutateAsync({ user_id: inviteUserId.trim(), role: inviteRole })
      toast.success('Member added')
      setInviting(false)
      setInviteUserId('')
    } catch (error) {
      toastAxiosError(error)
    }
  }

  if (!orgId) {
    return (
      <div className="flex w-full max-w-[1240px] flex-col gap-5 pb-8">
        <p className="py-10 text-center text-sm text-muted-foreground">
          Create an organization first, then workspaces live inside it.
        </p>
      </div>
    )
  }

  return (
    <div className="flex w-full max-w-[1240px] flex-col gap-5 pb-8">
      <PageHeader
        title="Workspaces"
        breadcrumb={
          <>
            Settings&nbsp;&nbsp;/&nbsp;&nbsp;Storage &amp;
            Workspace&nbsp;&nbsp;/&nbsp;&nbsp;Workspaces
          </>
        }
        description={
          <>
            Every workspace you belong to, drawn to scale. One square is 1 GB of quota, a filled
            square is 1 GB in use.
          </>
        }
        actions={
          <Button
            className="h-10 shrink-0 rounded-full px-[18px] text-sm font-semibold"
            onClick={() => setOpenAdd(true)}
          >
            <IconPlus className="size-[15px]" aria-hidden="true" />
            New workspace
          </Button>
        }
      />

      {/* Floor plan */}
      <section className="@container bg-fine-grid-board overflow-hidden rounded-2xl border border-border p-6">
        {rooms.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            No workspaces in {organization?.name ?? 'this organization'} yet.
          </p>
        ) : (
          <div className="flex flex-wrap items-stretch gap-5">
            {rooms.map((room) => (
              <RoomTile
                key={room.workspace.id}
                room={room}
                selected={selectedRoom?.workspace.id === room.workspace.id}
                onSelect={() => setSelectedWsId(room.workspace.id)}
                onSwitch={() => selectWorkspace(room.workspace.id)}
              />
            ))}

            <button
              type="button"
              onClick={() => setOpenAdd(true)}
              className="flex min-h-[280px] w-[188px] shrink-0 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border-[1.5px] border-dashed border-[#94a3b8] bg-white/50 p-3 text-center transition-colors hover:border-primary hover:bg-[#f3f9fe] dark:bg-card/50"
            >
              <span className="flex size-9 items-center justify-center rounded-full border border-[#cbd5e1] bg-white">
                <IconPlus className="size-4 text-primary" aria-hidden="true" />
              </span>
              <span className="text-[13px] font-bold">Build a new room</span>
              <span className="text-[11.5px] leading-snug text-muted-foreground">
                {unassignedLabel}.
              </span>
              {orphanAccounts.length > 0 && (
                <span className="mt-1 rounded-full bg-[#e3f0fb] px-3 py-[5px] font-geist-mono text-[10.5px] font-bold text-[#0060ab]">
                  {orphanAccounts.length} UNASSIGNED
                </span>
              )}
            </button>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-4 text-[11.5px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-3 rounded-[3px] bg-primary" aria-hidden="true" /> used
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="size-3 rounded-[3px] border border-[#cbd5e1] bg-white"
              aria-hidden="true"
            />{' '}
            free
          </span>
          <span>1 square ≈ 1 GB (scaled past 100 GB)</span>
          <span className="ml-auto hidden sm:inline">
            Sizes from connected providers&apos; reported quota — rooms without a report draw at 1
            GB.
          </span>
        </div>
      </section>

      {/* Inside the selected room + forecast */}
      {selectedRoom && (
        <InsideRoom
          room={selectedRoom}
          members={selectedMembers}
          accounts={selectedAccounts}
          orphanCount={orphanAccounts.length}
          currentUserId={currentUserId}
          onRename={() => {
            setNewName(selectedRoom.workspace.name)
            setRenaming(true)
          }}
          onInvite={() => setInviting(true)}
          onRemoveMember={(m) => setRemovingMember(m)}
        />
      )}

      <footer className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-[12.5px] leading-relaxed text-muted-foreground">
          Renames apply right away. Room size follows the connected providers&apos; quota.
        </p>
        <Button
          className="h-10 shrink-0 rounded-full px-[18px] text-sm font-semibold"
          onClick={() => setOpenAdd(true)}
        >
          <IconPlus className="size-4" aria-hidden="true" />
          New workspace
        </Button>
      </footer>

      {orgId && (
        <AddWorkspaceForm
          orgId={orgId}
          open={openAdd}
          onOpenChange={setOpenAdd}
          onCreated={(ws) => {
            setOpenAdd(false)
            setSelectedWsId(ws.id)
            selectWorkspace(ws.id)
          }}
        />
      )}

      <WorkspacesDialogs
        renaming={renaming}
        onRenamingChange={setRenaming}
        newName={newName}
        onNewNameChange={setNewName}
        renamePending={updateWs.isPending}
        onRename={() => void handleRename()}
        inviting={inviting}
        onInvitingChange={setInviting}
        inviteUserId={inviteUserId}
        onInviteUserIdChange={setInviteUserId}
        inviteRole={inviteRole}
        onInviteRoleChange={setInviteRole}
        invitePending={addMember.isPending}
        onInvite={() => void handleInvite()}
        removingMember={removingMember}
        onRemovingMemberChange={setRemovingMember}
        workspaceName={selectedRoom?.workspace.name}
        onRemoveConfirm={async () => {
          if (!removingMember) return
          try {
            await removeMember.mutateAsync(removingMember.user_id)
            toast.success('Member removed')
            setRemovingMember(null)
          } catch (error) {
            toastAxiosError(error)
          }
        }}
      />
    </div>
  )
}
