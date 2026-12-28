import { Button, Tooltip, TooltipContent, TooltipTrigger } from '@cloudrive/shared/ui'
import { IconCloudUpload, IconHelpCircle } from '@tabler/icons-react'

import { usePoolUploads } from '@/components/block/pools/pool-upload-context'

import { WorkspaceIndexing } from './indexing-status'
import ThemeToggle from './theme-toggle'
import UserMenu from './user-menu'

export default function HeaderActions({
  showMobileTheme = false,
}: { showMobileTheme?: boolean } = {}) {
  const { openUpload } = usePoolUploads()
  return (
    <div className="ml-auto flex items-center gap-[8px] max-[380px]:gap-0 [&_button]:max-w-[40px] [&_button]:max-h-[40px] [&_[data-slot=avatar]]:max-w-[40px] [&_[data-slot=avatar]]:max-h-[40px]">
      {openUpload && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Upload to Virtual Drive"
              onClick={() => openUpload()}
            >
              <IconCloudUpload className="size-4.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Upload to Virtual Drive</TooltipContent>
        </Tooltip>
      )}
      <WorkspaceIndexing />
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
