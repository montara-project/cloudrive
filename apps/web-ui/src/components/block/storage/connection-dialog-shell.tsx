import type { FormEventHandler, ReactElement, ReactNode } from 'react'

import { cn } from '@cloudrive/shared/lib'
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from '@cloudrive/shared/ui'
import { X } from 'lucide-react'

export function ConnectionDialogShell({
  open,
  onOpenChange,
  trigger,
  opener,
  blockOutsideClick,
  wide,
  oauth,
  busy,
  title,
  description,
  onSubmit,
  status,
  footer,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  trigger?: ReactElement
  opener?: Element | null
  blockOutsideClick?: boolean
  wide: boolean
  oauth: boolean
  busy: boolean
  title: ReactNode
  description: ReactNode
  onSubmit: FormEventHandler<HTMLFormElement>
  status?: ReactNode
  footer: ReactNode
  children: ReactNode
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogPortal>
        <DialogOverlay className="bg-[#0D203C63] backdrop-filter-none!" />
      </DialogPortal>
      <DialogContent
        onCloseAutoFocus={(e) => {
          if (opener instanceof HTMLElement) {
            e.preventDefault()
            opener.focus()
          }
        }}
        onInteractOutside={blockOutsideClick ? (e) => e.preventDefault() : undefined}
        overlay={false}
        showCloseButton={false}
        className={cn(
          'max-h-[calc(100dvh-24px)] w-[calc(100%-24px)] overflow-hidden rounded-[20px] border-0 p-0 font-nunito text-[#14243D] shadow-[0_20px_60px_#0D203C33] sm:rounded-[20px] dark:text-foreground',
          wide ? 'max-w-[644px]' : 'max-w-[588px]'
        )}
      >
        <form className="flex min-h-0 flex-col" onSubmit={onSubmit}>
          <div
            className={cn(
              'scrollbar-seamless min-h-0 overflow-y-auto px-4 pt-5 sm:px-7 sm:pt-6',
              oauth ? 'pb-[26px]' : 'pb-[23px]'
            )}
          >
            <div className="flex items-center justify-between gap-3">
              <DialogTitle className="text-[22px] leading-[34px] font-black sm:text-2xl sm:leading-[34px]">
                {title}
              </DialogTitle>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close"
                disabled={busy}
                onClick={() => onOpenChange(false)}
                className="size-11 shrink-0 text-[#526781] sm:size-[34px] dark:text-muted-foreground"
              >
                <X className="size-5!" />
              </Button>
            </div>
            <DialogDescription className="mt-3 text-[15px] leading-[21px] font-semibold text-[#526781] dark:text-muted-foreground">
              {description}
            </DialogDescription>
            {children}
          </div>
          {status}
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t bg-[#F8FAFD] px-4 py-4 max-sm:[&_button]:px-3 max-[380px]:[&_button]:text-[13px] sm:min-h-[82px] sm:px-7 dark:bg-card">
            {footer}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
