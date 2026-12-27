import {
  IconBrandDropbox,
  IconBrandGoogleDrive,
  IconBrandOnedrive,
  IconBucket,
  IconCloud,
  IconNetwork,
} from '@tabler/icons-react'

import { cn } from '../../../lib/utils'

type ProviderIconProps = {
  slug?: string | null
  name?: string | null
  protocol?: string | null
  className?: string
}

// BRANDS maps known provider slugs to their brand glyph and color so account
// cards read at a glance like the provider's own console. Unknown slugs fall
// back to a neutral cloud.
const BRANDS: Record<string, { Icon: typeof IconCloud; className: string }> = {
  google_drive: { Icon: IconBrandGoogleDrive, className: 'text-[#34A853]' },
  dropbox: { Icon: IconBrandDropbox, className: 'text-[#0061FF]' },
  onedrive: { Icon: IconBrandOnedrive, className: 'text-[#0364B8]' },
  // SMB/NAS shares have no brand to borrow a glyph from; a network share
  // icon in the neutral color reads like the bucket treatment below.
  smb: { Icon: IconNetwork, className: 'text-muted-foreground' },
}

export default function ProviderIcon({ slug, protocol, className }: ProviderIconProps) {
  const brand = slug ? BRANDS[slug] : undefined

  if (brand) {
    const Icon = brand.Icon
    return (
      <span
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted',
          className
        )}
      >
        <Icon className={cn('size-5', brand.className)} />
      </span>
    )
  }

  if (protocol?.startsWith('s3')) {
    return (
      <span
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted',
          className
        )}
      >
        <IconBucket className="size-5 text-muted-foreground" />
      </span>
    )
  }

  return (
    <span
      className={cn(
        'flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary',
        className
      )}
    >
      <IconCloud className="size-5" />
    </span>
  )
}
