import { SimpleAlertDialog, SimpleDialog } from '@cloudrive/shared/block'
import { Button, Input } from '@cloudrive/shared/ui'

import type { Models } from '@/lib/api/models'

export function OrganizationsDialogs({
  inviteOpen,
  onInviteOpenChange,
  inviteEmail,
  onInviteEmailChange,
  inviteRole,
  onInviteRoleChange,
  invitePending,
  onInvite,
  removing,
  onRemovingChange,
  removingName,
  onRemoveConfirm,
  revoking,
  onRevokingChange,
  onRevokeConfirm,
}: {
  inviteOpen: boolean
  onInviteOpenChange: (open: boolean) => void
  inviteEmail: string
  onInviteEmailChange: (email: string) => void
  inviteRole: 'admin' | 'member'
  onInviteRoleChange: (role: 'admin' | 'member') => void
  invitePending: boolean
  onInvite: () => void
  removing: boolean
  onRemovingChange: (open: boolean) => void
  removingName?: string
  onRemoveConfirm: () => void
  revoking: Models.OrganizationInvitation | null
  onRevokingChange: (inv: Models.OrganizationInvitation | null) => void
  onRevokeConfirm: () => void
}) {
  return (
    <>
      <SimpleDialog
        title="Invite to this seat"
        description="They get an email with a link to join this organization."
        open={inviteOpen}
        onOpenChange={onInviteOpenChange}
      >
        <div className="flex flex-col gap-3">
          <label htmlFor="invite-email" className="flex flex-col gap-1.5 text-sm font-medium">
            Email
            <Input
              id="invite-email"
              type="email"
              value={inviteEmail}
              onChange={(e) => onInviteEmailChange(e.target.value)}
              placeholder="teammate@montara.id"
              autoFocus
            />
          </label>
          <div
            className="flex gap-1 rounded-xl bg-muted/70 p-1"
            role="radiogroup"
            aria-label="Invitation role"
          >
            {(['admin', 'member'] as const).map((role) => (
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
            <Button variant="outline" onClick={() => onInviteOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={onInvite} disabled={!inviteEmail.trim() || invitePending}>
              {invitePending ? 'Sending…' : 'Send invitation'}
            </Button>
          </div>
        </div>
      </SimpleDialog>

      <SimpleAlertDialog
        open={removing}
        onOpenChange={(open) => !open && onRemovingChange(false)}
        title="Free this seat?"
        description={
          removingName
            ? `${removingName} loses access to this organization immediately. Their files and workspaces stay theirs.`
            : ''
        }
        confirmText="Free this seat"
        variant="destructive"
        onConfirm={onRemoveConfirm}
      />

      <SimpleAlertDialog
        open={!!revoking}
        onOpenChange={(open) => !open && onRevokingChange(null)}
        title="Revoke invitation"
        description={
          revoking
            ? `Revoke the invitation for ${revoking.email}? The link stops working right away.`
            : ''
        }
        confirmText="Revoke invitation"
        variant="destructive"
        onConfirm={onRevokeConfirm}
      />
    </>
  )
}
