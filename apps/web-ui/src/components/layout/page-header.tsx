import { createContext, useContext } from 'react'
export const ShellTitle = createContext('')

/** Page, button and tab styles for the organization, workspace and virtual pool pages. */
export const pageShell =
  'flex min-w-0 flex-col gap-4 font-nunito text-[15px] font-semibold text-[#14243d] [--border:#dfe8f2] [--muted-foreground:#526781] [--primary:#006dc5] dark:text-foreground dark:[--border:#304158] dark:[--muted-foreground:#afc1db] dark:[--primary:#9addff]'
export const outlinePill =
  'h-11 sm:h-[42px] rounded-full border-border px-5 font-extrabold whitespace-normal shadow-none'
export const destructivePill =
  'h-11 sm:h-[42px] rounded-full px-5 font-extrabold whitespace-normal shadow-none'
export const lineTabs =
  'h-auto w-full justify-start gap-x-3 overflow-x-auto border-b p-0 [scrollbar-width:none] sm:gap-x-6'
export const lineTab =
  'min-h-12 flex-none px-1 text-[15px] font-extrabold focus-visible:ring-inset focus-visible:ring-offset-0'

interface PageHeaderProps {
  title: React.ReactNode
  description?: React.ReactNode
  breadcrumb?: React.ReactNode
  headingRef?: React.Ref<HTMLHeadingElement>
  actions?: React.ReactNode
}
export default function PageHeader({
  title,
  description,
  breadcrumb,
  headingRef,
  actions,
}: PageHeaderProps) {
  const repeated = title === useContext(ShellTitle)
  return (
    <header className="flex flex-wrap items-center justify-between gap-2 font-nunito empty:hidden">
      <div className="min-w-0 flex-[1_1_20rem]">
        {breadcrumb && <p className="mb-1.5 text-xs text-muted-foreground">{breadcrumb}</p>}
        <h1
          ref={headingRef}
          tabIndex={headingRef ? -1 : undefined}
          className={
            repeated ? 'sr-only' : 'text-2xl font-black tracking-tight wrap-anywhere sm:text-[28px]'
          }
        >
          {title}
        </h1>
        {description && (
          <p className="text-[15px] leading-[21px] font-semibold text-[#526781] wrap-anywhere dark:text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
          {actions}
        </div>
      )}
    </header>
  )
}
