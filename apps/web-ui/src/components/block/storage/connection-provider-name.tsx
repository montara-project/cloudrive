import { Server } from 'lucide-react'

import type { Models } from '@/lib/api/models'

import { connectionProviders } from './connection-providers'

export function ProviderName({
  provider,
  option = false,
  title,
  logo,
  method,
}: {
  provider: Models.Provider
  option?: boolean
  title?: string
  logo?: string
  method?: string
}) {
  const info = connectionProviders.get(provider.slug)
  const src = logo ?? info?.src
  return (
    <span className="flex min-w-0 items-center gap-3">
      {src ? <img src={src} alt="" width={25} height={25} /> : <Server className="size-6" />}
      <span className="flex min-w-0 flex-col items-start sm:flex-row sm:items-center">
        <span className={option ? 'sm:w-[169px]' : 'max-w-full truncate'}>
          {title ?? info?.name ?? provider.name}
        </span>
        {option && (
          <span className="text-left text-[13px] font-semibold text-[#526781] sm:text-sm dark:text-muted-foreground">
            {method ?? info?.method ?? 'Local folder'}
          </span>
        )}
      </span>
    </span>
  )
}
