import { cn } from '@cloudrive/shared/lib'
import { IconStar, IconStarFilled } from '@tabler/icons-react'

type StarToggleProps = {
  tabIndex?: number
  disabled?: boolean
  active: boolean
  onToggle: () => void
  label?: string
}

/**
 * StarToggle is the per-row star. It stops the click so the surrounding row
 * link still navigates the rest of the time, and it is a real button so the
 * keyboard can reach it.
 */
export default function StarToggle({
  tabIndex,
  active,
  onToggle,
  label,
  disabled,
}: StarToggleProps) {
  return (
    <button
      tabIndex={tabIndex}
      type="button"
      disabled={disabled}
      aria-pressed={active}
      aria-label={active ? `Unstar ${label ?? 'file'}` : `Star ${label ?? 'file'}`}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onToggle()
      }}
      className={cn(
        'core-action flex shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors',
        active
          ? 'text-amber-800 dark:text-amber-400 hover:bg-amber-500/10'
          : 'text-muted-foreground hover:bg-muted hover:text-foreground'
      )}
    >
      {active ? <IconStarFilled className="size-4" /> : <IconStar className="size-4" />}
    </button>
  )
}
