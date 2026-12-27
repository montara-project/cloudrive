import { Separator } from '@cloudrive/shared/ui'

interface PageHeaderProps {
  title: React.ReactNode
  description?: React.ReactNode
  breadcrumb?: React.ReactNode
  headingRef?: React.Ref<HTMLHeadingElement>
  /** Page actions, shown on the right. */
  actions?: React.ReactNode
}

/**
 * The header every signed-in page shares with the dashboard: title and
 * description on the left, page actions on the right, a separator underneath.
 * The utility cluster (members, invite, link / help / notifications) lives in
 * the top bar (HeaderActions), not here.
 */
export default function PageHeader({
  title,
  description,
  breadcrumb,
  headingRef,
  actions,
}: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-5 md:gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-[1_1_20rem]">
          {breadcrumb && <p className="mb-1.5 text-xs text-muted-foreground">{breadcrumb}</p>}
          <h1
            ref={headingRef}
            tabIndex={headingRef ? -1 : undefined}
            className="text-2xl font-bold tracking-tight wrap-anywhere"
          >
            {title}
          </h1>
          {description && (
            <p className="mt-1 text-sm text-muted-foreground wrap-anywhere">{description}</p>
          )}
        </div>
        {actions && (
          <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
            {actions}
          </div>
        )}
      </header>
      <Separator />
    </div>
  )
}
