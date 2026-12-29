import { useAppForm } from '@cloudrive/shared/hooks'
import { axiosErrorMessage } from '@cloudrive/shared/lib'
import {
  BusyLabel,
  Button,
  Dialog,
  DialogOverlay,
  DialogPortal,
  DialogContent,
  DialogDescription,
  DialogTitle,
  FieldError,
  Input,
  Select,
  SelectContent,
  SelectTrigger,
  SelectItem,
  SelectValue,
} from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { Check, CircleCheck, Copy, Mail, TriangleAlert, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import {
  CreateInvitationSchema,
  type CreateInvitationDto,
} from '@/lib/api/dtos/organization/schema'
import { queries } from '@/lib/api/queries'

import { organizationDate } from './directory'

const control =
  'h-[46px] w-full rounded-[10px] border-[#c6d8f0] px-[13px] text-[16px]! font-semibold shadow-none sm:text-[15px]! dark:border-input'
const primary =
  'h-[42px] rounded-full bg-[#0078d4] px-[18px] text-[14.5px] font-extrabold text-white shadow-none hover:bg-[#0069bb]'
const secondary =
  'h-[42px] rounded-full border-[#dfe8f2] px-[18px] text-[14.5px] font-bold shadow-none dark:border-input'
const footer =
  'flex shrink-0 flex-wrap justify-end gap-[10px] border-t border-[#dfe8f2] bg-[#f7f9fc] px-4 py-[19px] sm:px-[28px] dark:border-border dark:bg-muted'
const fieldStyle = 'flex flex-col gap-[8px] text-[14.5px] leading-[20px] font-extrabold'
const required = (
  <span aria-hidden className="text-destructive">
    *
  </span>
)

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
  const [copied, setCopied] = useState(false)
  const opener = useRef<Element | null>(null)
  const input = useRef<HTMLInputElement>(null)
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
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close()
      }}
    >
      <DialogPortal>
        <DialogOverlay className="bg-[#0d203c63] backdrop-blur-[2px]!" />
      </DialogPortal>
      <DialogContent
        overlay={false}
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          opener.current = document.activeElement
          document.getElementById('invite-email')?.focus()
        }}
        onCloseAutoFocus={(event) => {
          if (opener.current instanceof HTMLElement) {
            event.preventDefault()
            opener.current.focus()
          }
        }}
        className="max-h-[calc(100dvh-24px)] w-[calc(100%-24px)] max-w-[588px] gap-0 overflow-y-auto rounded-[20px] border-0 p-0 font-nunito text-[#14243d] shadow-[0_20px_60px_#0d203c33] sm:rounded-[20px] dark:text-foreground"
      >
        <div className="flex items-center justify-between gap-3 px-4 pt-[24px] sm:px-[28px]">
          <DialogTitle className="text-[22px] leading-[34px] font-black sm:text-[24px]">
            {result ? 'Invitation created' : 'Invite member'}
          </DialogTitle>
          <button
            type="button"
            aria-label="Close"
            disabled={create.isPending}
            onClick={close}
            className="grid size-[34px] place-items-center rounded-full text-[#526781] hover:bg-muted dark:text-muted-foreground"
          >
            <X size={20} />
          </button>
        </div>
        {result ? (
          <>
            <div className="flex min-w-0 flex-col gap-[18px] px-4 pt-[12px] pb-[26px] sm:px-[28px]">
              <DialogDescription className="text-[15px] leading-[23px] font-semibold wrap-anywhere text-[#526781] dark:text-muted-foreground">
                Only {result.email} can use this link. It expires on{' '}
                {organizationDate(result.expires_at)}.
              </DialogDescription>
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
                  The invitation email wasn’t sent. Copy the link before closing and share it
                  directly with the invitee.
                </p>
              )}
              <label htmlFor="invitation-link" className={fieldStyle}>
                Invitation link
                <Input
                  ref={input}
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
            </div>
            <div className={footer}>
              <Button variant="outline" className={secondary} onClick={close}>
                Done
              </Button>
              <Button className={primary} onClick={copy}>
                {copied ? (
                  <>
                    <Check />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy />
                    Copy link
                  </>
                )}
              </Button>
            </div>
          </>
        ) : (
          <form
            className="min-w-0"
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              if (!create.isPending) void form.handleSubmit()
            }}
          >
            <fieldset
              disabled={create.isPending}
              className="flex min-w-0 flex-col gap-[18px] px-4 pt-[12px] pb-[26px] sm:px-[28px]"
            >
              <DialogDescription className="text-[15px] leading-[23px] font-semibold wrap-anywhere text-[#526781] dark:text-muted-foreground">
                Create a one-time invitation to join {name || 'this organization'}. The link expires
                in seven days.
              </DialogDescription>
              <form.Field name="email">
                {(field) => (
                  <div className={fieldStyle}>
                    <label htmlFor="invite-email">Email address {required}</label>
                    <Input
                      id="invite-email"
                      name="email"
                      autoComplete="off"
                      type="email"
                      required
                      placeholder="teammate@example.com"
                      className={control}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      aria-invalid={!!field.state.meta.errors.length}
                      aria-describedby={field.state.meta.errors.length ? 'invite-error' : undefined}
                    />
                    <FieldError id="invite-error" errors={field.state.meta.errors} />
                  </div>
                )}
              </form.Field>
              <form.Field name="role">
                {(field) => (
                  <div className={fieldStyle}>
                    <label htmlFor="invite-role">Organization role {required}</label>
                    <Select
                      required
                      value={field.state.value}
                      onValueChange={(role) =>
                        field.handleChange(role === 'admin' ? 'admin' : 'member')
                      }
                    >
                      <SelectTrigger id="invite-role" className={control}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="member">Member</SelectItem>
                        <SelectItem value="admin">Admin</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </form.Field>
              {create.isError && (
                <p role="alert" className="text-sm text-destructive">
                  {axiosErrorMessage(create.error)}
                </p>
              )}
            </fieldset>
            <div className={footer}>
              <Button
                type="button"
                variant="outline"
                className={secondary}
                disabled={create.isPending}
                onClick={close}
              >
                Cancel
              </Button>
              <Button type="submit" className={primary} disabled={create.isPending}>
                {create.isPending ? (
                  <BusyLabel>Creating…</BusyLabel>
                ) : (
                  <>
                    <Mail />
                    Create invitation
                  </>
                )}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
