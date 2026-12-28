import type { ReactNode } from 'react'

import { SimpleDialog } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import z from 'zod'

/** `phrase` makes the user type it before the action can run. */
export function ConfirmDialog({
  title,
  description,
  phrase,
  confirmText,
  destructive,
  pending,
  disabled,
  onConfirm,
  close,
  children,
}: {
  title: string
  description: string
  phrase?: string
  confirmText: string
  destructive?: boolean
  pending: boolean
  disabled?: boolean
  onConfirm: () => void
  close: () => void
  children?: ReactNode
}) {
  const form = useAppForm({
    defaultValues: { phrase: '' },
    validators: {
      onSubmit: z.object({
        phrase: z.string().refine((value) => !phrase || value.trim() === phrase, {
          message: `Type ${phrase} exactly as shown`,
        }),
      }),
    },
    onSubmit: () => {
      if (!pending && !disabled) onConfirm()
    },
  })
  return (
    <SimpleDialog
      open
      onOpenChange={(open) => !open && !pending && close()}
      title={title}
      description={description}
    >
      <form
        className="max-h-[65dvh] space-y-4 overflow-y-auto p-0.5"
        onSubmit={(event) => {
          event.preventDefault()
          void form.handleSubmit()
        }}
      >
        {children}
        {phrase && (
          <form.AppField name="phrase">
            {(field) => (
              <field.TextField
                label={`Type ${phrase} to confirm`}
                autoComplete="off"
                disabled={pending}
              />
            )}
          </form.AppField>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={pending} onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant={destructive ? 'destructive' : 'primary'}
            disabled={pending || disabled}
          >
            {pending ? <BusyLabel>Working…</BusyLabel> : confirmText}
          </Button>
        </div>
      </form>
    </SimpleDialog>
  )
}
