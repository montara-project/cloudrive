import type { ComponentProps } from 'react'

import { cn } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { IconPlus } from '@tabler/icons-react'

export function ConnectAccountButton({ className, ...props }: ComponentProps<'button'>) {
  return (
    <Button
      type="button"
      className={cn(
        'h-11 rounded-full bg-[#0078D4] px-5 font-nunito font-extrabold text-white hover:bg-[#0069BF]',
        className
      )}
      {...props}
    >
      <IconPlus aria-hidden="true" />
      Connect account
    </Button>
  )
}
