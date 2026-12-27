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
import { Separator } from '../../ui/separator'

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
        className={cn('flex max-h-[90dvh] flex-col overflow-y-auto p-0', sizeClass)}
      >
        <form
          className="flex flex-none flex-col md:[@media(min-height:40rem)]:min-h-0 md:[@media(min-height:40rem)]:flex-1"
          onSubmit={onSubmit}
        >
          <AlertDialogHeader className="px-3 pt-4 pb-4 sm:px-6 sm:pt-6">
            <AlertDialogTitle>{title}</AlertDialogTitle>
            <AlertDialogDescription className={cn(!description && 'sr-only')}>
              {description}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <Separator />

          <div className="px-3 pt-4 pb-6 sm:px-6 md:[@media(min-height:40rem)]:overflow-y-auto">
            <div className="space-y-4 pr-1">{children}</div>
          </div>

          <Separator />

          <AlertDialogFooter className="p-4 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:py-1.5 [&>button]:whitespace-normal">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {cancelText}
            </Button>
            <Button
              type="submit"
              variant="primary"
              aria-busy={loading}
              disabled={loading || disabled}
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
