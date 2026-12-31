import { useDirection } from '@radix-ui/react-direction'
import React, { useMemo, useRef } from 'react'

import { cn } from '../../../lib/utils'
import DialogContent, {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog'

interface SimpleDialogProps {
  title: string
  description?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  children: React.ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
  className?: string
}

export default function SimpleDialog({
  title,
  description,
  open,
  onOpenChange,
  children,
  size = 'md',
  className,
}: SimpleDialogProps) {
  const direction = useDirection()
  // Without a trigger, Radix leaves focus on the page when the dialog closes.
  const opener = useRef<HTMLElement | null>(null)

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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'scrollbar-seamless max-h-[calc(100dvh-24px)] w-[calc(100%-24px)] rounded-[20px] p-0 font-nunito sm:rounded-[20px] [&>button]:text-[#526781] dark:[&>button]:text-muted-foreground [&>button]:end-3 [&>button]:top-3 [&>button]:grid [&>button]:size-11 [&>button]:place-items-center',
          sizeClass,
          className
        )}
        dir={direction}
        onOpenAutoFocus={() => {
          opener.current = document.activeElement as HTMLElement | null
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          opener.current?.focus()
        }}
      >
        <DialogHeader className="mb-0 px-5 pt-5 pb-2 text-left sm:px-6 sm:pt-6">
          <DialogTitle className="pr-8 text-[22px] font-black tracking-tight sm:text-2xl">
            {title}
          </DialogTitle>
          <DialogDescription
            className={cn(
              'pr-8 text-[15px] font-semibold text-[#526781] dark:text-muted-foreground',
              !description && 'sr-only'
            )}
          >
            {description}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="px-5 pt-2 pb-5 text-sm sm:px-6">{children}</DialogBody>
      </DialogContent>
    </Dialog>
  )
}
