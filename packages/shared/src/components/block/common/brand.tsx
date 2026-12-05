import { cn } from '../../../lib/utils'

interface CloudriveLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  className?: string
}

export function CloudriveLogo({ size = 'md', className }: CloudriveLogoProps) {
  const sizeMap = {
    xs: 24,
    sm: 32,
    md: 42,
    lg: 52,
    xl: 62,
  }

  const textSize = {
    xs: 'text-lg',
    sm: 'text-xl',
    md: 'text-2xl',
    lg: 'text-3xl',
    xl: 'text-4xl',
  }

  return (
    <span className={`inline-flex items-center gap-1 ${className ?? ''}`}>
      <img
        src="/static/images/cloudrive.png"
        width={sizeMap[size]}
        height={sizeMap[size]}
        alt="brand logo"
      />
      <span
        className={cn(
          textSize[size],
          'font-semibold tracking-tight mt-1 text-neutral-900 dark:text-foreground'
        )}
      >
        Cloud<span className="text-blue-600 dark:text-blue-400">rive</span>
      </span>
    </span>
  )
}
