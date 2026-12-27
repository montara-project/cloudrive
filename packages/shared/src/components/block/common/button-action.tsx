import { IconLoader2, IconPlus, IconTrash } from '@tabler/icons-react'
import { type VariantProps } from 'class-variance-authority'

import type { buttonVariants } from '../../ui/button-variants'

import { cn } from '../../../lib/utils'
import { Button } from '../../ui/button'

type ButtonProps = React.ComponentProps<'button'> & VariantProps<typeof buttonVariants>

interface ButtonRemoveProps extends ButtonProps {
  onClick: () => void
  loading?: boolean
  withIcon?: boolean
  withText?: boolean
}

export function ButtonRemove({
  onClick,
  loading,
  disabled,
  withIcon = true,
  withText = true,
  className,
  ...props
}: ButtonRemoveProps) {
  const renderIcon = () => {
    if (withIcon) {
      return loading ? (
        <IconLoader2 className="animate-spin" />
      ) : (
        <IconTrash className="size-4 text-destructive" />
      )
    }
    return null
  }

  const renderText = () => {
    if (withText) {
      return loading ? <span>Removing...</span> : <span>Remove</span>
    }
    return null
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={cn(
        'border-destructive bg-destructive/5 text-destructive hover:bg-destructive/10',
        className
      )}
      onClick={onClick}
      disabled={disabled || loading}
      {...props}
    >
      {renderIcon()}
      {renderText()}
    </Button>
  )
}

interface ButtonAddProps extends ButtonProps {
  label: string
  onClick: () => void
}

export function ButtonAdd({ label, onClick, ...props }: ButtonAddProps) {
  return (
    <Button type="button" variant="outline" size="sm" onClick={onClick} {...props}>
      <IconPlus className="size-4" />
      <span>{label}</span>
    </Button>
  )
}
