import { Button } from '@cloudrive/shared/ui'
import { IconFolderCheck, IconPlus, IconShare, IconDatabase, IconStack2 } from '@tabler/icons-react'

import illustration from '@/assets/storage-pools.webp'

import { GoogleAccount, primaryButton } from '../drive/shared-controls'
import { poolHeading } from './pool-parts'

const steps = [
  [
    'Connect your Google accounts',
    'Start with the account that owns the folder. Then connect the accounts you want to use for uploads.',
    GoogleAccount,
  ],
  [
    'Share the folder in Google Drive',
    'Give each additional account Editor access. Cloudrive keeps existing files and permissions in place.',
    IconShare,
  ],
  [
    'Check the folder and create your pool',
    'Choose New pool and paste the folder link, or use Rescan to find eligible shared folders.',
    IconFolderCheck,
  ],
] as const

const driveSteps = [
  [
    'Connect the folder owner’s Google Drive',
    'Start with the account that owns the folder, then connect the other accounts you want to use.',
    GoogleAccount,
  ],
  [
    'Create a storage pool',
    'In Google Drive, give the other accounts Editor access. In Storage Pools, choose New pool and paste the folder link.',
    IconDatabase,
  ],
  [
    'Open the drive here',
    'Browse the shared folder or upload files. Smart upload picks the connected account with the most free space.',
    IconStack2,
  ],
] as const

export function PoolSetup({
  connected,
  create,
  openPools,
}: {
  connected: boolean
  create: () => void
  openPools?: () => void
}) {
  return (
    <>
      <section className="flex flex-col-reverse overflow-hidden rounded-2xl bg-[#eff6ff] dark:bg-primary/10 @min-[42rem]:flex-row">
        <div className="flex flex-1 min-h-[228px] flex-col items-start justify-center gap-3 p-5 @min-[42rem]:p-8">
          <h2 className="text-[26px] font-black tracking-tight leading-tight">
            Set up your first {openPools ? 'virtual drive' : 'storage pool'}
          </h2>
          <p className="max-w-[555px] text-base text-muted-foreground">
            {openPools
              ? 'Each storage pool appears here as one drive. Browse a shared folder across Google accounts without making copies.'
              : 'Use one shared Google Drive folder across several accounts. Cloudrive can choose an account with enough space for each upload.'}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-3">
            <Button className={primaryButton} onClick={create}>
              <IconPlus />
              {connected ? 'New pool' : 'Connect Google Drive'}
            </Button>
            {openPools && (
              <Button
                variant="outline"
                className="rounded-full h-10 max-md:h-11 px-5 border-border shadow-none text-primary font-extrabold"
                onClick={openPools}
              >
                <IconDatabase />
                Open Storage Pools
              </Button>
            )}
          </div>
        </div>
        <img
          alt=""
          src={illustration}
          className="w-full max-h-48 object-cover object-right dark:brightness-75 @min-[42rem]:max-h-none @min-[42rem]:w-[44.4%] @min-[42rem]:max-w-[560px] @min-[42rem]:self-stretch @min-[42rem]:[mask-image:linear-gradient(to_right,transparent,black_26%)]"
        />
      </section>
      <section className="space-y-3.5">
        <h2 className={poolHeading}>{openPools ? 'How to get started' : 'How it works'}</h2>
        <ol className="rounded-[15px] border divide-y">
          {(openPools ? driveSteps : steps).map(([title, description, Icon], i) => (
            <li key={title} className="flex items-center gap-4 min-h-[92px] px-4 py-4 sm:px-6">
              <span className="grid size-[34px] place-items-center rounded-full shrink-0 bg-primary/10 text-primary font-black">
                {i + 1}
              </span>
              <div className="flex-1">
                <h3 className="font-extrabold text-[15px]">{title}</h3>
                <p className="mt-1.5 text-muted-foreground">{description}</p>
              </div>
              <span className="hidden sm:block text-muted-foreground [&_svg]:size-[22px] [&_img]:size-6">
                <Icon />
              </span>
            </li>
          ))}
        </ol>
      </section>
    </>
  )
}
