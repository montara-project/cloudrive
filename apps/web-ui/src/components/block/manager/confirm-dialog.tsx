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
        className="space-y-4 p-0.5"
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
        <div className="flex flex-wrap justify-end gap-2.5">
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-full border-border px-5 font-bold shadow-none sm:h-[42px]"
            disabled={pending}
            onClick={close}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant={destructive ? 'destructive' : 'primary'}
            className={
              destructive
                ? 'h-11 rounded-full bg-[#c52e3b] px-5 font-extrabold text-white shadow-none hover:bg-[#a32431] sm:h-[42px]'
                : 'h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white shadow-none hover:bg-[#0069BF] sm:h-[42px]'
            }
            disabled={pending || disabled}
          >
            {pending ? <BusyLabel>Working…</BusyLabel> : confirmText}
          </Button>
        </div>
      </form>
    </SimpleDialog>
  )
}
