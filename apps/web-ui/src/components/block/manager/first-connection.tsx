import { Button } from '@cloudrive/shared/ui'
import { IconPlus } from '@tabler/icons-react'

import illustration from '@/assets/recent.png'

import { ConnectionDialog } from '../storage/connection-dialog'
import { connectionProviders } from '../storage/connection-providers'
import { ProviderLogo } from './manager-account'
const primary = 'rounded-full bg-[#0078d4] px-5 font-extrabold text-white hover:bg-[#0069bf]'
const copy = {
  overview: [
    'Connect an account to see storage usage',
    'Track available space, set upload limits and find files to clean up across your connected accounts.',
    'Connect account',
  ],
  cleanup: [
    'Connect storage to find files to clean up',
    'Scan for large files, duplicates and empty folders. You’ll review the results before anything moves to Trash.',
    'Connect account',
  ],
  rebalance: [
    'Connect Google Drive to rebalance storage',
    'Choose the root folder of an active Google Drive account. Cloudrive suggests files to move and waits for your approval.',
    'Connect Google Drive',
  ],
  transfers: [
    'Connect two accounts to transfer files',
    'Use Google Drive or S3-compatible storage. Connect a source and a destination to copy or move files between them.',
    'Connect first account',
  ],
  settings: [
    'Connect an account to set storage limits',
    'Set aside space for other apps and choose when to get alerts. Rebalance rules need Google Drive connected at its root.',
    'Connect account',
  ],
}
export function FirstConnection({
  wsId,
  tab = 'overview',
}: {
  wsId: string
  tab?: keyof typeof copy
}) {
  const [title, description, action] = copy[tab]
  return (
    <div className="flex min-h-[68dvh] flex-col items-center justify-center gap-3 py-8 text-center">
      <img
        src={illustration}
        alt=""
        width={295}
        height={204}
        className="max-h-[22vh] object-contain dark:invert dark:hue-rotate-180 dark:mix-blend-screen"
      />
      <h2 className="text-[25px] font-black leading-tight tracking-tight">{title}</h2>
      <p className="max-w-[500px] text-base text-muted-foreground">{description}</p>
      <ConnectionDialog wsId={wsId}>
        <Button className={primary + ' mt-3 h-11'}>
          <IconPlus />
          {action}
        </Button>
      </ConnectionDialog>
      <div className="mt-7 flex flex-wrap justify-center gap-x-6 gap-y-3 text-[13px] font-semibold text-muted-foreground">
        {Array.from(connectionProviders)
          .filter(
            ([slug]) =>
              slug !== 'local' &&
              (tab !== 'transfers' || slug === 'google_drive' || slug === 's3_compatible')
          )
          .map(([slug, provider]) => (
            <span key={slug} className="flex items-center gap-2">
              <ProviderLogo slug={slug} />
              {provider.name}
            </span>
          ))}
      </div>
    </div>
  )
}
