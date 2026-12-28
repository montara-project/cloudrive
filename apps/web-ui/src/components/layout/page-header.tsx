import { createContext, useContext } from 'react'
export const ShellTitle = createContext('')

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
    <header className="flex flex-wrap items-center justify-between gap-2 empty:hidden">
      <div className="min-w-0 flex-[1_1_20rem]">
        {breadcrumb && <p className="mb-1.5 text-xs text-muted-foreground">{breadcrumb}</p>}
        <h1
          ref={headingRef}
          tabIndex={headingRef ? -1 : undefined}
          className={repeated ? 'sr-only' : 'text-lg font-semibold tracking-tight wrap-anywhere'}
        >
          {title}
        </h1>
        {description && (
          <p className="text-[13px] leading-5 text-muted-foreground wrap-anywhere">{description}</p>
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
