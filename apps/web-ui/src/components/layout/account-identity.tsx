import ProviderIcon from '@cloudrive/shared/block/provider-icon'

import { providerTitle } from './account-name'

type Provider = { slug?: string; provider?: string; protocol?: string }

export function AccountIcon({ slug, provider, protocol }: Provider) {
  const title = provider || providerTitle(slug) || 'Storage'
  const s3 = slug?.startsWith('s3') || slug === 'b2' || title === 'Backblaze B2' || title === 'B2'
  return (
    <span role="img" aria-label={title} title={title} className="inline-flex shrink-0 align-middle">
      <ProviderIcon
        slug={slug}
        protocol={protocol || (s3 ? 's3' : undefined)}
        className="size-[16px] bg-transparent [&_svg]:size-[16px]"
      />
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
