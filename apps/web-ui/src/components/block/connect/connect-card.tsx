import { CloudriveLogo } from '@cloudrive/shared/block'

export const primaryAction =
  'h-11 w-full rounded-full bg-[#0078D4] px-5 font-extrabold whitespace-normal text-white shadow-none hover:bg-[#0068ba]'
export const outlineAction =
  'h-11 w-full rounded-full border-border px-5 font-extrabold whitespace-normal shadow-none'

export function ConnectCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="bg-finegrid grid min-h-svh place-items-center bg-[#f2f6fa] p-3 font-nunito sm:p-6 dark:bg-background">
      <section className="flex w-full max-w-md min-w-0 flex-col gap-5 wrap-anywhere rounded-[20px] bg-white p-5 ring-1 ring-border ring-inset sm:p-8 dark:bg-card">
        <CloudriveLogo size="lg" className="max-w-full flex-wrap justify-center" />
        <h1 className="text-2xl font-black tracking-tight text-balance">{title}</h1>
        {children}
      </section>
    </main>
  )
}
