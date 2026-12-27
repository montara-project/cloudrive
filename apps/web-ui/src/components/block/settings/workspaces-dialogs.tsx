import { SimpleAlertDialog, SimpleDialog } from '@cloudrive/shared/block'
import { BusyLabel, Button, Input } from '@cloudrive/shared/ui'

import type { Models } from '@/lib/api/models'

import { humanizeUserId } from './workspaces-parts'

export function WorkspacesDialogs({
  renaming,
  onRenamingChange,
  newName,
  onNewNameChange,
  renamePending,
  onRename,
  inviting,
  onInvitingChange,
  inviteUserId,
  onInviteUserIdChange,
  inviteRole,
  onInviteRoleChange,
  invitePending,
  onInvite,
  removingMember,
  onRemovingMemberChange,
  workspaceName,
  onRemoveConfirm,
}: {
  renaming: boolean
  onRenamingChange: (open: boolean) => void
  newName: string
  onNewNameChange: (name: string) => void
  renamePending: boolean
  onRename: () => void
  inviting: boolean
  onInvitingChange: (open: boolean) => void
  inviteUserId: string
  onInviteUserIdChange: (id: string) => void
  inviteRole: 'admin' | 'member' | 'viewer'
  onInviteRoleChange: (role: 'admin' | 'member' | 'viewer') => void
  invitePending: boolean
  onInvite: () => void
  removingMember: Models.WorkspaceMember | null
  onRemovingMemberChange: (m: Models.WorkspaceMember | null) => void
  workspaceName?: string
  onRemoveConfirm: () => void
}) {
  return (
    <>
      <SimpleDialog
        title="Rename workspace"
        description="The new name shows everywhere this workspace appears."
        open={renaming}
        onOpenChange={onRenamingChange}
      >
        <div className="flex flex-col gap-3">
          <label htmlFor="ws-rename" className="flex flex-col gap-1.5 text-sm font-medium">
            Name
            <Input
              id="ws-rename"
              value={newName}
              onChange={(e) => onNewNameChange(e.target.value)}
              autoFocus
            />
          </label>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => onRenamingChange(false)}>
              Cancel
            </Button>
            <Button onClick={onRename} disabled={!newName.trim() || renamePending}>
              {renamePending ? <BusyLabel>Saving…</BusyLabel> : 'Rename'}
            </Button>
          </div>
        </div>
      </SimpleDialog>

      <SimpleDialog
        title="Invite member"
        description="Add an existing user to this workspace by user ID."
        open={inviting}
        onOpenChange={onInvitingChange}
      >
        <div className="flex flex-col gap-3">
          <label htmlFor="ws-invite-user" className="flex flex-col gap-1.5 text-sm font-medium">
            User ID
            <Input
              id="ws-invite-user"
              value={inviteUserId}
              onChange={(e) => onInviteUserIdChange(e.target.value)}
              placeholder="user_…"
              autoFocus
            />
          </label>
          <div
            className="flex gap-1 rounded-xl bg-muted/70 p-1"
            role="radiogroup"
            aria-label="Workspace role"
          >
            {(['admin', 'member', 'viewer'] as const).map((role) => (
              <button
                key={role}
                type="button"
                role="radio"
                aria-checked={inviteRole === role}
                aria-label={`${role} role`}
                onClick={() => onInviteRoleChange(role)}
                className={`flex-1 cursor-pointer rounded-[10px] px-3 py-2 text-sm font-bold capitalize ${
                  inviteRole === role
                    ? 'border-[1.5px] border-primary bg-white shadow-xs dark:bg-card'
                    : 'border-[1.5px] border-transparent'
                }`}
              >
                {role}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => onInvitingChange(false)}>
              Cancel
            </Button>
            <Button onClick={onInvite} disabled={!inviteUserId.trim() || invitePending}>
              {invitePending ? <BusyLabel>Adding…</BusyLabel> : 'Add member'}
            </Button>
          </div>
        </div>
      </SimpleDialog>

      <SimpleAlertDialog
        open={!!removingMember}
        onOpenChange={(open) => !open && onRemovingMemberChange(null)}
        title="Remove member?"
        description={
          removingMember
            ? `${humanizeUserId(removingMember.user_id)} loses access to ${workspaceName} immediately.`
            : ''
        }
        confirmText="Remove member"
        variant="destructive"
        onConfirm={onRemoveConfirm}
      />
    </>
  )
}
