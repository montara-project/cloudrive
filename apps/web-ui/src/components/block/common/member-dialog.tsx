import { useAppForm } from '@cloudrive/shared/hooks'
import { axiosErrorMessage } from '@cloudrive/shared/lib'
import {
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { Check, Copy, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import {
  AddWorkspaceMemberSchema,
  type AddWorkspaceMemberDto,
} from '@/lib/api/dtos/workspace/schema'

import {
  InvitationResultView,
  invitationDescription,
  useInvitationCopy,
  type InvitationResult,
} from '../organizations/invitation-dialog'
import { invitationFromAddResult } from './member-dialog-model'
import SettingsFormDialog, { control, DialogField } from './settings-form-dialog'

interface MemberDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  roles: { value: string; label: string }[]
  onSubmit: (body: AddWorkspaceMemberDto) => Promise<unknown>
}

export default function MemberDialog({
  open,
  onOpenChange,
  title,
  roles,
  onSubmit,
}: MemberDialogProps) {
  const [result, setResult] = useState<InvitationResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { copied, input, copy } = useInvitationCopy()
  const form = useAppForm({
    defaultValues: { email: '', role: roles[0]?.value ?? 'member' } as AddWorkspaceMemberDto,
    validators: { onSubmit: AddWorkspaceMemberSchema },
    onSubmit: async ({ value }) => {
      setError(null)
      try {
        const body = await onSubmit(value)
        const invitation = invitationFromAddResult(body)
        if (invitation) {
          setResult(invitation)
        } else {
          toast.success('Member added')
          form.reset()
          onOpenChange(false)
        }
      } catch (submitError) {
        setError(axiosErrorMessage(submitError))
      }
    },
  })
  const close = () => {
    setResult(null)
    setError(null)
    form.reset()
    onOpenChange(false)
  }

  return (
    open && (
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(pending) => (
          <SettingsFormDialog
            title={result ? 'Invitation created' : title}
            description={
              result
                ? invitationDescription(result)
                : 'Organization members are added right away; anyone else receives an invitation to join the organization and this workspace.'
            }
            close={close}
            cancel={result ? 'Done' : 'Cancel'}
            pending={result ? false : pending}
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
                  <UserPlus />
                  Add member
                </>
              )
            }
            busy="Adding…"
            onSubmit={result ? copy : form.handleSubmit}
          >
            {result ? (
              <InvitationResultView result={result} inputRef={input} />
            ) : (
              <>
                <form.Field name="email">
                  {(field) => (
                    <DialogField
                      id="member-email"
                      label="Email address"
                      errors={field.state.meta.errors}
                    >
                      <Input
                        id="member-email"
                        type="email"
                        required
                        autoComplete="off"
                        placeholder="teammate@example.com"
                        className={control + ' h-[46px]'}
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value.trim())}
                        aria-invalid={!!field.state.meta.errors.length}
                        aria-describedby={
                          field.state.meta.errors.length ? 'member-email-error' : undefined
                        }
                      />
                    </DialogField>
                  )}
                </form.Field>
                <form.Field name="role">
                  {(field) => (
                    <DialogField id="member-role" label="Role" errors={field.state.meta.errors}>
                      <Select
                        required
                        value={field.state.value}
                        onValueChange={(role) =>
                          field.handleChange(
                            role === 'admin' ? 'admin' : role === 'viewer' ? 'viewer' : 'member'
                          )
                        }
                      >
                        <SelectTrigger id="member-role" className={control + ' h-[46px]'}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {roles.map(({ value, label }) => (
                            <SelectItem key={value} value={value}>
                              {label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </DialogField>
                  )}
                </form.Field>
                {error && (
                  <p role="alert" className="text-sm text-destructive">
                    {error}
                  </p>
                )}
              </>
            )}
          </SettingsFormDialog>
        )}
      </form.Subscribe>
    )
  )
}
