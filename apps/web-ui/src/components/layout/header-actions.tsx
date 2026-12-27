import { Button, Tooltip, TooltipContent, TooltipTrigger } from '@cloudrive/shared/ui'
import { IconHelpCircle } from '@tabler/icons-react'

import ThemeToggle from './theme-toggle'
import UserMenu from './user-menu'

export default function HeaderActions({
  showMobileTheme = false,
}: { showMobileTheme?: boolean } = {}) {
  return (
    <div className="ml-auto flex items-center gap-[8px] [&_button]:max-w-[40px] [&_button]:max-h-[40px] [&_[data-slot=avatar]]:max-w-[40px] [&_[data-slot=avatar]]:max-h-[40px]">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" asChild>
            <a href="https://cloudrive.us.ci" target="_blank" rel="noreferrer" aria-label="Help">
              <IconHelpCircle className="size-4.5" />
            </a>
          </Button>
        </TooltipTrigger>
        <TooltipContent>Help center</TooltipContent>
      </Tooltip>
      <ThemeToggle showOnMobile={showMobileTheme} />
      <UserMenu />
    </div>
  )
}
