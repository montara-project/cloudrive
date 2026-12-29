import { Button, Tooltip, TooltipContent, TooltipTrigger } from '@cloudrive/shared/ui'
import { IconCloudUpload } from '@tabler/icons-react'

import { usePoolUploads } from '@/components/block/pools/pool-upload-context'

import { WorkspaceIndexing } from './indexing-status'
import ThemeToggle from './theme-toggle'
import UserMenu from './user-menu'

export default function HeaderActions({
  showMobileTheme = false,
  profile = false,
}: { showMobileTheme?: boolean; profile?: boolean } = {}) {
  const { openUpload } = usePoolUploads()
  return (
    <div className="flex shrink-0 items-center gap-1.5 max-[380px]:gap-0.5 [&_[data-slot=avatar]]:max-w-[40px] [&_[data-slot=avatar]]:max-h-[40px]">
      {!profile && openUpload && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Upload to Virtual Drive"
              onClick={() => openUpload()}
              className="size-9 rounded-[10px] text-[#344963] hover:bg-[#F0F5FA] hover:text-[#14243C] max-md:size-11 [&_svg]:opacity-100! dark:text-[#CBD5E1] dark:hover:bg-[#192438] dark:hover:text-[#EEF2F7]"
            >
              <IconCloudUpload className="size-[19px]" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Upload to Virtual Drive</TooltipContent>
        </Tooltip>
      )}
      <WorkspaceIndexing />
      {!profile && <ThemeToggle showOnMobile={showMobileTheme} />}
      <UserMenu />
    </div>
  )
}
