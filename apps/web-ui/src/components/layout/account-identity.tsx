import ProviderIcon from '@cloudrive/shared/block/provider-icon'
import { cn } from '@cloudrive/shared/lib'
import { IconDatabase, IconStack2 } from '@tabler/icons-react'

import aws from '@/assets/s3/aws.svg'
import b2 from '@/assets/s3/b2.png'
import e2 from '@/assets/s3/e2.png'
import hetzner from '@/assets/s3/hetzner.png'
import spaces from '@/assets/s3/spaces.svg'
import storj from '@/assets/s3/storj.svg'
import wasabi from '@/assets/s3/wasabi.svg'
import { logos as presetLogos } from '@/components/block/providers/model'
import { cloudDrive } from '@/components/block/storage/cloud-drives'
import { s3Guides } from '@/components/block/storage/s3-guides'

import { providerTitle } from './account-name'

const logos = new Map(Object.entries({ aws, b2, wasabi, spaces, hetzner, e2, storj }))

type Provider = { brand?: string; slug?: string; provider?: string; protocol?: string }

export function AccountIcon({
  slug,
  provider,
  protocol,
  brand = slug === 'b2' ? 'b2' : undefined,
}: Provider) {
  const drive = cloudDrive(brand)
  const logo = drive ? presetLogos[drive.kind] : logos.get(brand ?? '')
  const title =
    drive?.name ||
    (brand && logo && s3Guides.get(brand)?.name) ||
    provider ||
    providerTitle(slug) ||
    'Storage'
  const PoolIcon =
    slug === 'virtual_pool' ? IconStack2 : slug === 'shared_pool' ? IconDatabase : null
  const s3 = brand || slug?.startsWith('s3')
  return (
    <span role="img" aria-label={title} title={title} className="inline-flex shrink-0 align-middle">
      {PoolIcon ? (
        <PoolIcon className="size-[16px] text-primary" />
      ) : logo ? (
        <img
          src={logo}
          alt=""
          width={16}
          height={16}
          className={cn(
            'size-[16px] object-contain [color-scheme:light] dark:[color-scheme:dark]',
            brand === 'b2' && 'mx-[2px]',
            (brand === 'storj' || brand === 'e2') && 'rounded-[3px] dark:bg-white'
          )}
        />
      ) : (
        <ProviderIcon
          slug={slug}
          protocol={protocol || (s3 ? 's3' : undefined)}
          className="size-[16px] bg-transparent [&_svg]:size-[16px]"
        />
      )}
    </span>
  )
}

export function AccountIdentity({
  name,
  wrap,
  reflow,
  smallSuffix,
  ...provider
}: Provider & { name: string; wrap?: boolean; reflow?: boolean; smallSuffix?: boolean }) {
  const split = !wrap ? name.lastIndexOf(' · ') : -1
  return (
    <span title={name} className="inline-flex min-w-0 max-w-full items-center gap-1 align-middle">
      <AccountIcon {...provider} />
      {wrap ? (
        <span className="min-w-0 whitespace-normal wrap-anywhere">{name}</span>
      ) : (
        <span className={reflow ? 'flex min-w-0 gap-1 @max-[17rem]:block' : 'flex min-w-0 gap-1'}>
          <span
            className={
              reflow
                ? 'block truncate @max-[17rem]:whitespace-normal @max-[17rem]:wrap-anywhere'
                : 'truncate'
            }
          >
            {split < 0 ? name : name.slice(0, split)}
          </span>
          {split >= 0 && (
            <span
              className={
                'max-w-[65%] shrink-0 whitespace-normal wrap-anywhere' +
                (smallSuffix ? ' text-xs' : '')
              }
            >
              {name.slice(split)}
            </span>
          )}
        </span>
      )}
    </span>
  )
}
