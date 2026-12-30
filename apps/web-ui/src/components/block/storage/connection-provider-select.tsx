import { cn } from '@cloudrive/shared/lib'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@cloudrive/shared/ui'

import type { cloudOptions } from './cloud-drives'
import type { useStorageConnection } from './use-storage-connection'

import { logos } from '../providers/model'
import { inputStyle } from './connection-fields'
import { ProviderName } from './connection-provider-name'
import { connectionProviders } from './connection-providers'

type Connection = ReturnType<typeof useStorageConnection>
type Options = ReturnType<typeof cloudOptions>

export function ProviderSelect({
  provider,
  selected,
  title,
  options,
  available,
  providers,
  busy,
  onChange,
}: {
  provider?: Connection['available'][number]
  selected?: Options[number]
  title?: string
  options: Options
  available: Connection['available']
  providers: Connection['providers']
  busy: boolean
  onChange: (id: string) => void
}) {
  const drive = selected?.drive
  const smb = provider?.protocol === 'smb'
  const local = provider?.protocol === 'local'

  return (
    <>
      <Select
        indicatorPosition="right"
        value={selected?.id ?? provider?.id ?? ''}
        onValueChange={onChange}
        disabled={busy || !available.length}
        required
      >
        <SelectTrigger
          id="connect-provider"
          className={cn(
            inputStyle,
            'h-[50px] px-[15px] text-left font-bold data-[state=open]:border-[#0078D4] data-[state=open]:ring-1 data-[state=open]:ring-[#0078D4] [&[data-state=open]>svg]:rotate-180 sm:text-[15px]'
          )}
        >
          <SelectValue placeholder={providers.isLoading ? 'Loading providers…' : 'Select provider'}>
            {provider && (
              <ProviderName
                provider={provider}
                title={
                  drive ? drive.name + (local ? ' · Local folder' : smb ? ' · SMB' : '') : title
                }
                logo={drive && logos[drive.kind]}
              />
            )}
          </SelectValue>
        </SelectTrigger>
        <SelectContent
          collisionPadding={12}
          className="w-(--radix-select-trigger-width) rounded-[13px] font-nunito shadow-[0_10px_32px_#0D203C24]"
        >
          {options.map(({ id, drive, provider }) => (
            <SelectItem
              key={id}
              value={id}
              textValue={drive.name}
              className="min-h-[54px] rounded-lg ps-3 text-[15px] font-extrabold"
            >
              <ProviderName
                provider={provider}
                title={drive.name}
                logo={logos[drive.kind]}
                method={
                  drive.remote
                    ? drive.method
                    : provider.slug === 'local'
                      ? 'Local folder'
                      : 'SMB network share'
                }
                option
              />
            </SelectItem>
          ))}
          {available.map((p) => (
            <SelectItem
              key={p.id}
              value={p.id}
              textValue={connectionProviders.get(p.slug)?.name ?? p.name}
              className="min-h-[54px] rounded-lg ps-3 text-[15px] font-extrabold text-[#14243D] not-first:mt-0.5 data-[state=checked]:bg-[#EAF4FF] data-[state=checked]:text-[#006ABF] dark:text-foreground dark:data-[state=checked]:bg-primary/10 dark:data-[state=checked]:text-primary"
            >
              <ProviderName provider={p} option />
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {providers.isError ? (
        <p role="alert">
          Could not load providers.{' '}
          <button type="button" className="underline" onClick={() => void providers.refetch()}>
            Retry
          </button>
        </p>
      ) : providers.isSuccess && !available.length ? (
        <p role="status">No storage providers are available in this workspace.</p>
      ) : null}
    </>
  )
}
