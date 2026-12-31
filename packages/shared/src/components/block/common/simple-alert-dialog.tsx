import { useDirection } from '@radix-ui/react-direction'
import { useRef } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../ui/alert-dialog'

interface SimpleAlertDialogProps {
  title: string
  description?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onCancel?: () => void
  onConfirm?: () => void
  cancelText?: string
  confirmText?: string
  variant?: 'primary' | 'destructive'
}

const pill = 'h-11 rounded-full px-5 shadow-none sm:h-[42px]'

export default function SimpleAlertDialog({
  title,
  description,
  open,
  onOpenChange,
  onConfirm,
  onCancel,
  cancelText = 'Cancel',
  confirmText = 'Proceed',
  variant = 'destructive',
}: SimpleAlertDialogProps) {
  const direction = useDirection()
  // Without a trigger, Radix leaves focus on the page when the dialog closes.
  const opener = useRef<HTMLElement | null>(null)

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        dir={direction}
        onOpenAutoFocus={() => {
          opener.current = document.activeElement as HTMLElement | null
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          opener.current?.focus()
        }}
        className="flex max-h-[calc(100dvh-24px)] w-[calc(100%-24px)] flex-col gap-0 overflow-hidden rounded-[20px] p-0 font-nunito sm:rounded-[20px]"
      >
        <AlertDialogHeader className="scrollbar-seamless min-h-0 space-y-2 overflow-y-auto px-5 pt-6 pb-4 text-left max-[380px]:px-4 sm:px-6">
          <AlertDialogTitle className="text-[22px] font-black tracking-tight sm:text-2xl">
            {title}
          </AlertDialogTitle>
          {description && (
            <AlertDialogDescription className="text-[15px] font-semibold text-[#526781] dark:text-muted-foreground">
              {description}
            </AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter className="shrink-0 flex-row flex-wrap justify-end gap-2.5 border-t bg-[#F8FAFD] px-5 py-4 max-[380px]:px-4 sm:space-x-0 dark:bg-card">
          <AlertDialogCancel
            onClick={onCancel}
            className={`${pill} mt-0 border-border font-bold sm:mt-0`}
          >
            {cancelText}
          </AlertDialogCancel>
          <AlertDialogAction
            variant={variant}
            // A second click can land while the dialog is closing.
            onClick={() => open && onConfirm?.()}
            className={
              variant === 'primary'
                ? `${pill} bg-[#0078D4] font-extrabold text-white hover:bg-[#0068ba]`
                : `${pill} font-extrabold`
            }
          >
            {confirmText}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
