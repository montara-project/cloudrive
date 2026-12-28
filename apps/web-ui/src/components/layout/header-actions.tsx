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
    <div className="ml-auto flex items-center gap-1 max-[380px]:gap-0 [&_[data-slot=avatar]]:max-w-[40px] [&_[data-slot=avatar]]:max-h-[40px]">
      {openUpload && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Upload to a storage pool"
              onClick={() => openUpload()}
            >
              <IconCloudUpload className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Upload to a storage pool</TooltipContent>
        </Tooltip>
      )}
      <WorkspaceIndexing />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" className="hidden sm:inline-flex" asChild>
            <a href="https://cloudrive.us.ci" target="_blank" rel="noreferrer" aria-label="Help">
              <IconHelpCircle className="size-4" />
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
