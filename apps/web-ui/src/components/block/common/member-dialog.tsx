import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import {
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { UserPlus } from 'lucide-react'
import { toast } from 'sonner'

import { AddWorkspaceMemberSchema } from '@/lib/api/dtos/workspace/schema'

import SettingsFormDialog, { control, DialogField } from './settings-form-dialog'

interface MemberDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  roles: { value: string; label: string }[]
  onSubmit: (body: { user_id: string; role: string }) => Promise<unknown>
}

export default function MemberDialog({
  open,
  onOpenChange,
  title,
  roles,
  onSubmit,
}: MemberDialogProps) {
  const form = useAppForm({
    defaultValues: { user_id: '', role: roles[0]?.value ?? 'member' },
    validators: { onSubmit: AddWorkspaceMemberSchema },
    onSubmit: async ({ value }) => {
      try {
        await onSubmit(value)
        toast.success('Member added')
        onOpenChange(false)
        form.reset()
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })

  return (
    open && (
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(pending) => (
          <SettingsFormDialog
            title={title}
            description="Enter an existing user’s ID and choose their access level."
            close={() => {
              form.reset()
              onOpenChange(false)
            }}
            pending={pending}
            submit={
              <>
                <UserPlus />
                Add member
              </>
            }
            busy="Adding…"
            onSubmit={form.handleSubmit}
          >
            <form.Field name="user_id">
              {(field) => (
                <DialogField id="member-id" label="User ID" errors={field.state.meta.errors}>
                  <Input
                    id="member-id"
                    required
                    placeholder="UUID of the user"
                    className={control + ' h-[46px]'}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value.trim())}
                    aria-invalid={!!field.state.meta.errors.length}
                    aria-describedby={
                      field.state.meta.errors.length ? 'member-id-error' : undefined
                    }
                  />
                </DialogField>
              )}
            </form.Field>
            <form.Field name="role">
              {(field) => (
                <DialogField id="member-role" label="Role" errors={field.state.meta.errors}>
                  <Select required value={field.state.value} onValueChange={field.handleChange}>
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
          </SettingsFormDialog>
        )}
      </form.Subscribe>
    )
  )
}
