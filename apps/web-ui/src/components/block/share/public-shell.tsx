import type { ReactNode } from 'react'

import { CloudriveLogo } from '@cloudrive/shared/block'

export function PublicShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="bg-finegrid grid min-h-screen place-items-center bg-[#f2f6fa] p-3 font-nunito sm:p-6 dark:bg-background">
      <section className="flex min-w-0 w-full max-w-md wrap-anywhere flex-col gap-4 rounded-[20px] bg-white p-5 ring-1 ring-border ring-inset sm:p-8 dark:bg-card">
        <div className="flex flex-col items-center gap-[10px] text-center">
          <CloudriveLogo size="lg" className="max-w-full flex-wrap justify-center" />
          <p className="text-[15px] leading-[22px] font-semibold text-muted-foreground">
            All your clouds. One drive.
          </p>
        </div>
        <h1 className="text-2xl font-black tracking-tight sm:text-[28px]">{title}</h1>
        {children}
      </section>
    </main>
  )
}

export const publicButton =
  'h-11 w-full rounded-full bg-[#0078D4] px-5 font-extrabold whitespace-normal text-white shadow-none hover:bg-[#0068ba] sm:h-[42px]'
