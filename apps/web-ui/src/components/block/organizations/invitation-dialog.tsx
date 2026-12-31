import { useAppForm } from '@cloudrive/shared/hooks'
import { axiosErrorMessage } from '@cloudrive/shared/lib'
import {
  Input,
  Select,
  SelectContent,
  SelectTrigger,
  SelectItem,
  SelectValue,
} from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { Check, CircleCheck, Copy, Mail, TriangleAlert } from 'lucide-react'
import { type RefObject, useRef, useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import {
  CreateInvitationSchema,
  type CreateInvitationDto,
} from '@/lib/api/dtos/organization/schema'
import { queries } from '@/lib/api/queries'

import SettingsFormDialog, { control, DialogField } from '../common/settings-form-dialog'
import { organizationDate } from './directory'

export type InvitationResult = Models.OrganizationInvitation & { email_sent: boolean }

export function useInvitationCopy() {
  const [copied, setCopied] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  async function copy() {
    if (!input.current) return
    try {
      await navigator.clipboard.writeText(input.current.value)
      setCopied(true)
      toast.success('Link copied')
    } catch {
      input.current?.select()
      toast.error('Select the link and copy it manually.')
    }
  }
  return { copied, input, copy }
}

export function InvitationResultView({
  result,
  inputRef,
}: {
  result: InvitationResult
  inputRef: RefObject<HTMLInputElement | null>
}) {
  return (
    <>
      {result.email_sent ? (
        <p
          role="status"
          className="flex gap-3 rounded-[11px] bg-emerald-50 p-4 font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
        >
          <CircleCheck className="size-5 shrink-0" />
          Invitation email accepted for delivery.
        </p>
      ) : (
        <p
          role="status"
          className="flex items-start gap-[12px] rounded-[11px] bg-[#fff6e5] px-[16px] py-[15px] text-[14.5px] leading-[22px] font-semibold text-[#884500] dark:bg-amber-950 dark:text-amber-200"
        >
          <TriangleAlert className="mt-0.5 size-[17px] shrink-0" />
          The invitation email wasn’t sent. Copy the link before closing and share it directly with
          the invitee.
        </p>
      )}
      <label htmlFor="invitation-link" className="flex flex-col gap-2 text-sm font-extrabold">
        Invitation link
        <Input
          ref={inputRef}
          id="invitation-link"
          autoFocus
          readOnly
          className={
            control +
            ' h-[50px] font-geist-mono font-medium! read-only:bg-background! sm:text-[14px]!'
          }
          value={window.location.origin + '/invite#' + result.token}
          onFocus={(e) => e.target.select()}
        />
      </label>
    </>
  )
}

export function invitationDescription(result: InvitationResult) {
  return (
    <>
      Only {result.email} can use this link. It expires on {organizationDate(result.expires_at)}.
    </>
  )
}

export default function InvitationDialog({
  orgId,
  name,
  open,
  onOpenChange,
}: {
  orgId: string
  name?: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const create = useMutation(queries.organizations.invitations.create(orgId))
  const { copied, input, copy } = useInvitationCopy()
  const result = create.data?.data
  const form = useAppForm({
    defaultValues: { email: '', role: 'member' } as CreateInvitationDto,
    validators: { onSubmit: CreateInvitationSchema },
    onSubmit: ({ value }) => {
      create.mutate(value)
    },
  })
  const close = () => {
    if (!create.isPending) onOpenChange(false)
  }
  return (
    open && (
      <SettingsFormDialog
        title={result ? 'Invitation created' : 'Invite member'}
        description={
          result ? (
            invitationDescription(result)
          ) : (
            <>
              Create a one-time invitation to join {name || 'this organization'}. The link expires
              in seven days.
            </>
          )
        }
        close={close}
        cancel={result ? 'Done' : 'Cancel'}
        pending={create.isPending}
        busy="Creating…"
        onSubmit={result ? copy : form.handleSubmit}
        submit={
          result ? (
            copied ? (
              <>
                <Check />
                Copied
              </>
            ) : (
              <>
                <Copy />
                Copy link
              </>
            )
          ) : (
            <>
              <Mail />
              Create invitation
            </>
          )
        }
      >
        {result ? (
          <InvitationResultView result={result} inputRef={input} />
        ) : (
          <>
            <form.Field name="email">
              {(field) => (
                <DialogField
                  id="invite-email"
                  label="Email address"
                  errors={field.state.meta.errors}
                >
                  <Input
                    id="invite-email"
                    name="email"
                    autoComplete="off"
                    type="email"
                    required
                    placeholder="teammate@example.com"
                    className={control + ' h-[46px]'}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    aria-invalid={!!field.state.meta.errors.length}
                    aria-describedby={
                      field.state.meta.errors.length ? 'invite-email-error' : undefined
                    }
                  />
                </DialogField>
              )}
            </form.Field>
            <form.Field name="role">
              {(field) => (
                <DialogField
                  id="invite-role"
                  label="Organization role"
                  errors={field.state.meta.errors}
                >
                  <Select
                    required
                    value={field.state.value}
                    onValueChange={(role) =>
                      field.handleChange(role === 'admin' ? 'admin' : 'member')
                    }
                  >
                    <SelectTrigger id="invite-role" className={control + ' h-[46px]'}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="member">Member</SelectItem>
                      <SelectItem value="admin">Admin</SelectItem>
                    </SelectContent>
                  </Select>
                </DialogField>
              )}
            </form.Field>
            {create.isError && (
              <p role="alert" className="text-sm text-destructive">
                {axiosErrorMessage(create.error)}
              </p>
            )}
          </>
        )}
      </SettingsFormDialog>
    )
  )
}
