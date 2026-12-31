import React, { useMemo } from 'react'

import { cn } from '../../../lib/utils'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../ui/alert-dialog'
import { Button } from '../../ui/button'
import { Spinner } from '../../ui/loading'

interface SimpleAlertScrollableDialogFormProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  onSubmit: React.SubmitEventHandler<HTMLFormElement> | undefined
  children: React.ReactNode
  cancelText?: string
  confirmText?: string
  loading?: boolean
  disabled?: boolean
  size?: 'sm' | 'md' | 'lg' | 'xl'
}

export default function SimpleAlertScrollableDialogForm({
  open,
  onOpenChange,
  title,
  description,
  onSubmit,
  children,
  cancelText = 'Cancel',
  confirmText = 'Save',
  loading = false,
  disabled = false,
  size = 'xl',
}: SimpleAlertScrollableDialogFormProps) {
  const sizeClass = useMemo(() => {
    if (size === 'sm') {
      return 'max-w-md'
    }
    if (size === 'md') {
      return 'max-w-lg'
    }
    if (size === 'lg') {
      return 'max-w-2xl'
    }

    return 'max-w-4xl'
  }, [size])

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        className={cn(
          'flex max-h-[calc(100dvh-24px)] w-[calc(100%-24px)] flex-col overflow-hidden rounded-[20px] p-0 font-nunito sm:rounded-[20px]',
          sizeClass
        )}
      >
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit}>
          <div className="scrollbar-seamless min-h-0 flex-1 overflow-y-auto px-5 pt-5 pb-6 sm:px-7 sm:pt-6">
            <AlertDialogHeader className="pb-5 text-left">
              <AlertDialogTitle className="text-[22px] font-black tracking-tight sm:text-2xl">
                {title}
              </AlertDialogTitle>
              <AlertDialogDescription
                className={cn(
                  'text-[15px] font-semibold text-[#526781] dark:text-muted-foreground',
                  !description && 'sr-only'
                )}
              >
                {description}
              </AlertDialogDescription>
            </AlertDialogHeader>

            <div className="space-y-4">{children}</div>
          </div>

          <AlertDialogFooter className="shrink-0 flex-row flex-wrap justify-end gap-2.5 border-t bg-[#F8FAFD] px-5 py-4 max-[380px]:px-4 sm:space-x-0 sm:px-7 dark:bg-card">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="h-11 rounded-full border-border px-5 font-bold shadow-none sm:h-[42px]"
            >
              {cancelText}
            </Button>
            <Button
              type="submit"
              variant="primary"
              aria-busy={loading}
              disabled={loading || disabled}
              className="h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white shadow-none hover:bg-[#0068ba] sm:h-[42px]"
            >
              {loading && <Spinner />}
              {confirmText}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  )
}
