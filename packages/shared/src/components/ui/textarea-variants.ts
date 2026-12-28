import { cva } from 'class-variance-authority'

export const textareaVariants = cva(
  `
    w-full bg-background border border-input bg-background text-foreground shadow-xs shadow-black/5 transition-[color,box-shadow] 
    text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px]
    focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 [&[readonly]]:opacity-70
    aria-invalid:border-destructive aria-invalid:border-destructive/60 aria-invalid:ring-destructive/10 dark:aria-invalid:border-destructive dark:aria-invalid:ring-destructive/20
  `,
  {
    variants: {
      variant: {
        sm: 'px-2.5 py-2.5 text-base md:text-sm rounded-md',
        md: 'px-3 py-3 text-base md:text-sm rounded-md',
        lg: 'px-4 py-4 text-base md:text-sm rounded-md',
      },
    },
    defaultVariants: {
      variant: 'md',
    },
  }
)
