import { useTheme } from 'next-themes'
import * as React from 'react'
import { Toaster as Sonner } from 'sonner'

type ToasterProps = React.ComponentProps<typeof Sonner>

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = 'system' } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps['theme']}
      // Sonner v2 inverts toasts by default (black card on light theme), which
      // collides with the forced foreground color below — unreadable in light
      // mode. Pin toasts to the app's own surface in both themes instead.
      invert={false}
      className="group toaster font-nunito! [--border:#dfe8f2] [--muted-foreground:#526781] [--primary:#0078d4] dark:[--border:#304158] dark:[--muted-foreground:#afc1db] dark:[--primary:#9addff] [&_[data-type=success]>[data-icon]]:text-emerald-600 [&_[data-type=info]>[data-icon]]:text-sky-600 [&_[data-type=warning]>[data-icon]]:text-amber-600 [&_[data-type=error]>[data-icon]]:text-destructive dark:[&_[data-type=success]>[data-icon]]:text-emerald-400 dark:[&_[data-type=info]>[data-icon]]:text-sky-400 dark:[&_[data-type=warning]>[data-icon]]:text-amber-400"
      style={{ '--width': '400px' } as React.CSSProperties}
      toastOptions={{
        classNames: {
          // Custom toasts get this too, so the corners must match their own card.
          toast:
            'group toast rounded-[15px]! bg-background! text-foreground! border-border! shadow-lg! gap-3! text-sm!',
          icon: 'size-[30px]! m-0! justify-center! rounded-lg bg-current/10',
          title: 'font-bold! wrap-anywhere',
          description: 'text-[13px] font-semibold! text-muted-foreground!',
          actionButton:
            'h-8! rounded-[10px]! px-3! font-bold! bg-primary! text-white! dark:text-[#14243d]!',
          cancelButton: 'h-8! rounded-[10px]! px-3! font-bold! bg-secondary! text-foreground!',
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
