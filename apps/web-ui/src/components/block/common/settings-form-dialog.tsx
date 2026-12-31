import {
  BusyLabel,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  FieldError,
} from '@cloudrive/shared/ui'
import { type ReactNode, useRef } from 'react'

export const primary =
  'h-[42px] rounded-full bg-[#0078d4] px-5 font-extrabold text-white shadow-none hover:bg-[#0068ba] max-md:h-11'
export const control =
  'w-full rounded-[10px] border-[#cddbed] px-3 text-[15px] shadow-none focus-visible:border-[#0078d4] focus-visible:ring-1 focus-visible:ring-[#0078d4] dark:border-border'

export default function SettingsFormDialog({
  title,
  description,
  submit,
  cancel = 'Cancel',
  busy,
  pending,
  disabled = false,
  close,
  onSubmit,
  children,
}: {
  title: string
  description: ReactNode
  submit: ReactNode
  cancel?: string
  busy: string
  pending: boolean
  disabled?: boolean
  close: () => void
  onSubmit: () => void
  children: ReactNode
}) {
  const opener = useRef<Element | null>(null)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) close()
      }}
    >
      <DialogContent
        showCloseButton={!pending}
        onOpenAutoFocus={() => {
          opener.current = document.activeElement
        }}
        onCloseAutoFocus={(event) => {
          if (opener.current instanceof HTMLElement && opener.current.isConnected) {
            event.preventDefault()
            opener.current.focus()
          }
        }}
        className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[588px] overflow-hidden rounded-[20px] border-[#dfe8f2] p-0 font-nunito text-[15px] font-semibold text-[#14243d] shadow-xl sm:rounded-[20px] dark:border-border dark:text-foreground max-md:[&>button]:top-2 max-md:[&>button]:end-2 max-md:[&>button]:grid max-md:[&>button]:size-11 max-md:[&>button]:place-items-center"
      >
        <form
          className="flex min-h-0 flex-col"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            if (!pending && !disabled) onSubmit()
          }}
        >
          <DialogTitle className="shrink-0 pt-5 pr-14 pb-3 pl-5 text-2xl font-black tracking-tight sm:pt-7 sm:pl-7">
            {title}
          </DialogTitle>
          <div className="scrollbar-seamless min-h-0 overflow-y-auto overscroll-contain">
            <DialogDescription className="px-5 text-[15px] leading-[23px] text-[#465f7c] sm:px-7 dark:text-muted-foreground">
              {description}
            </DialogDescription>
            <fieldset
              disabled={pending}
              className="min-w-0 space-y-[18px] p-5 pt-[18px] sm:px-7 sm:pb-7"
            >
              {children}
            </fieldset>
          </div>
          <footer className="flex shrink-0 flex-wrap justify-end gap-2.5 border-t bg-[#f7f9fc] p-5 max-[380px]:gap-2 max-[380px]:px-3 max-[380px]:[&>button]:px-3 max-[380px]:[&>button>svg]:hidden sm:px-7 dark:bg-muted">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={close}
              className="h-[42px] rounded-full border-border px-4 font-bold shadow-none max-md:h-11"
            >
              {cancel}
            </Button>
            <Button className={primary} type="submit" disabled={pending || disabled}>
              {pending ? <BusyLabel>{busy}</BusyLabel> : submit}
            </Button>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function DialogField({
  id,
  label,
  optional,
  errors,
  children,
}: {
  id: string
  label: string
  optional?: boolean
  errors?: Array<{ message?: string } | undefined>
  children: ReactNode
}) {
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-extrabold">
        {label}{' '}
        {optional ? (
          <span className="font-semibold text-muted-foreground">(optional)</span>
        ) : (
          <span aria-hidden className="text-red-600 dark:text-red-400">
            *
          </span>
        )}
      </label>
      {children}
      <FieldError id={id + '-error'} errors={errors?.slice(0, 1)} />
    </div>
  )
}
