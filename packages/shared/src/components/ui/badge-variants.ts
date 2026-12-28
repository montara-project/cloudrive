import { cva } from 'class-variance-authority'

export const badgeVariants = cva(
  'inline-flex items-center max-w-full wrap-anywhere text-center justify-center border border-transparent font-medium focus:outline-hidden focus:ring-2 focus:ring-ring focus:ring-offset-2 [&_svg]:-ms-px [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-primary-foreground',
        secondary: 'bg-secondary text-secondary-foreground',
        success: 'bg-success text-success-foreground',
        warning: 'bg-warning text-warning-foreground',
        info: 'bg-info text-info-foreground',
        outline: 'bg-transparent border border-border text-secondary-foreground',
        destructive: 'bg-destructive text-destructive-foreground',
      },
      appearance: {
        default: '',
        light: '',
        outline: '',
        ghost: 'border-transparent bg-transparent',
      },
      disabled: {
        true: 'opacity-50 pointer-events-none',
      },
      size: {
        lg: 'rounded-md px-[0.5rem] min-h-7 min-w-7 gap-1.5 text-xs [&_svg]:size-3.5',
        md: 'rounded-md px-[0.45rem] min-h-6 min-w-6 gap-1.5 text-xs [&_svg]:size-3.5 ',
        sm: 'rounded-sm px-[0.325rem] min-h-5 min-w-5 gap-1 text-xs [&_svg]:size-3',
        xs: 'rounded-sm px-[0.25rem] min-h-5 min-w-4 gap-1 text-xs [&_svg]:size-3',
      },
      shape: {
        default: '',
        circle: 'rounded-full',
      },
    },
    compoundVariants: [
      /* Light */
      {
        variant: 'primary',
        appearance: 'light',
        className: 'text-primary bg-primary/5',
      },
      {
        variant: 'secondary',
        appearance: 'light',
        className: 'bg-secondary dark:bg-secondary/50 text-secondary-foreground',
      },
      {
        variant: 'success',
        appearance: 'light',
        className: 'text-success bg-success/5',
      },
      {
        variant: 'warning',
        appearance: 'light',
        className: 'text-warning bg-warning/5',
      },
      {
        variant: 'info',
        appearance: 'light',
        className: 'text-info bg-info/5',
      },
      {
        variant: 'destructive',
        appearance: 'light',
        className: 'text-destructive bg-destructive/5',
      },
      /* Outline */
      {
        variant: 'primary',
        appearance: 'outline',
        className: 'text-primary bg-primary/5 border-primary',
      },
      {
        variant: 'success',
        appearance: 'outline',
        className: 'text-success bg-success/5 border-success',
      },
      {
        variant: 'warning',
        appearance: 'outline',
        className: 'text-warning bg-warning/5 border-warning',
      },
      {
        variant: 'info',
        appearance: 'outline',
        className: 'text-info bg-info/5 border-info',
      },
      {
        variant: 'destructive',
        appearance: 'outline',
        className: 'text-destructive bg-destructive/5 border-destructive',
      },
      /* Ghost */
      {
        variant: 'primary',
        appearance: 'ghost',
        className: 'text-primary',
      },
      {
        variant: 'secondary',
        appearance: 'ghost',
        className: 'text-secondary-foreground',
      },
      {
        variant: 'success',
        appearance: 'ghost',
        className: 'text-success',
      },
      {
        variant: 'warning',
        appearance: 'ghost',
        className: 'text-warning',
      },
      {
        variant: 'info',
        appearance: 'ghost',
        className: 'text-info',
      },
      {
        variant: 'destructive',
        appearance: 'ghost',
        className: 'text-destructive',
      },

      { size: 'lg', appearance: 'ghost', className: 'px-0' },
      { size: 'md', appearance: 'ghost', className: 'px-0' },
      { size: 'sm', appearance: 'ghost', className: 'px-0' },
      { size: 'xs', appearance: 'ghost', className: 'px-0' },
    ],
    defaultVariants: {
      variant: 'primary',
      appearance: 'default',
      size: 'md',
    },
  }
)

export const badgeButtonVariants = cva(
  'cursor-pointer transition-opacity inline-flex items-center justify-center leading-none size-3.5 [&>svg]:opacity-100! [&>svg]:size-3.5! p-0 rounded-md -me-0.5 opacity-60 hover:opacity-100',
  {
    variants: {
      variant: {
        default: '',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
)
