import {
  AnimatedThemeToggler,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  buttonVariants,
} from '@cloudrive/shared/ui'
import { useTheme } from 'next-themes'

/**
 * The top-bar theme switch: AnimatedThemeToggler driven by next-themes, which
 * keeps owning persistence (`cloudrive-theme`). The tooltip trigger wraps the
 * toggler in a span — passed straight through, Radix's own onClick would land
 * on the toggler's button and replace the toggle. Hidden below sm, where the
 * icon cluster leaves the title no room; UserMenu carries the switch there.
 */
export default function ThemeToggle({ showOnMobile = false }: { showOnMobile?: boolean } = {}) {
  const { resolvedTheme, setTheme } = useTheme()

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={showOnMobile ? 'inline-flex' : 'hidden sm:inline-flex'}>
          <AnimatedThemeToggler
            className={buttonVariants({ variant: 'ghost', size: 'icon', className: 'core-action' })}
            theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
            onThemeChange={setTheme}
          />
        </span>
      </TooltipTrigger>
      <TooltipContent>Toggle theme</TooltipContent>
    </Tooltip>
  )
}
