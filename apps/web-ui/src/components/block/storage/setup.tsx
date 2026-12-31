import { Button } from '@cloudrive/shared/ui'
import { ArrowRight, Plug, Plus } from 'lucide-react'

import type { Models } from '@/lib/api/models'

import setup from '@/assets/storage-setup.webp'

import { connectionProviders } from './connection-providers'
export const connectClass =
  'h-[42px] rounded-full bg-[#0078d4] px-[18px] text-[15px] font-extrabold text-white shadow-none hover:bg-[#0068ba]'
export function StorageSetup({
  providers,
  compare,
  connect,
}: {
  providers: Models.Provider[]
  compare: () => void
  connect: (id?: string) => void
}) {
  return (
    <>
      <section className="relative flex min-h-[264px] items-center overflow-hidden rounded-[18px] bg-[#eff6ff] p-6 @3xl:px-[38px] dark:bg-primary/10">
        <img
          src={setup}
          alt=""
          className="absolute right-0 hidden h-full max-w-[52%] object-cover object-right @4xl:block dark:opacity-75 dark:mask-l-from-60%"
        />
        <div className="relative max-w-[475px] @4xl:w-[46%]">
          <h2 className="text-[26px] leading-9 font-black tracking-tight">
            No accounts connected yet
          </h2>
          <p className="mt-2 mb-6 text-base leading-[25px] text-muted-foreground">
            Connect an account to browse files and check available space. Your files stay with your
            provider.
          </p>
          <Button className={connectClass} onClick={() => connect()}>
            <Plug />
            Connect account
          </Button>
        </div>
      </section>
      <div className="mt-[34px] mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-black">Quick connect</h2>
        <button
          className="flex items-center gap-2 font-extrabold text-primary hover:underline"
          onClick={compare}
        >
          Compare providers <ArrowRight size={17} />
        </button>
      </div>
      <div className="grid gap-3 @xs:grid-cols-2 @2xl:grid-cols-3 @4xl:grid-cols-5">
        {Array.from(connectionProviders, ([slug, info]) => {
          const p = providers.find((item) => item.slug === slug)
          if (!p?.is_active || p.connect_restricted) return null
          return (
            <button
              key={slug}
              onClick={() => connect(p.id)}
              className="group relative flex items-center gap-3 rounded-[15px] border bg-card p-4 text-left hover:border-primary @xs:min-h-[138px] @xs:flex-col @xs:items-start @xs:gap-0 @xs:p-[18px]"
            >
              <img src={info.src} alt="" width={32} height={32} />
              <span className="absolute top-[18px] right-[18px] grid size-7 place-items-center rounded-full bg-[#eff6ff] text-primary group-hover:bg-primary group-hover:text-primary-foreground dark:bg-primary/15">
                <Plus size={17} />
              </span>
              <span className="pr-8 @xs:mt-4 @xs:pr-0">
                <strong className="block text-[16px] font-extrabold">{info.name}</strong>
                <span className="text-sm text-muted-foreground">
                  {slug === 'smb'
                    ? 'Username and password'
                    : slug === 's3_compatible'
                      ? 'Access keys'
                      : info.method}
                </span>
              </span>
            </button>
          )
        })}
      </div>
    </>
  )
}
