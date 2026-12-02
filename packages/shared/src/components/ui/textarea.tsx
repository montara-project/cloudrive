import type { VariantProps } from 'class-variance-authority'

import * as React from 'react'

import { cn } from '../../lib/utils'
import { textareaVariants } from './textarea-variants'

function Textarea({
  className,
  variant,
  ...props
}: React.ComponentProps<'textarea'> & VariantProps<typeof textareaVariants>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(textareaVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Textarea }
