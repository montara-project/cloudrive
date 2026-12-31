import { cn, hrefToLocation } from '@cloudrive/shared/lib'
import { IconAlertTriangle, IconChevronRight, IconCircleCheck, IconKey } from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'

import type { AccountHealth } from './dashboard-model'

import { plural, signInStatuses } from './dashboard-model'

type HealthItem = {
  key: string
  icon: React.ReactNode
  label: string
  tone: string
  href: string
}

/**
 * Account health is a reading of the same list the Storage page shows, so
 * each count links to that list already filtered rather than keeping its own
 * copy of the accounts. Healthy is the quiet default; sign-in and capacity
 * carry one strong color each, always paired with their own words.
 */
export default function AccountHealthStrip({
  health,
  orgId,
  wsId,
}: {
  health: AccountHealth
  orgId: string
  wsId: string
}) {
  const link = (status?: string) => {
    const params = new URLSearchParams()
    if (orgId) params.set('org', orgId)
    if (wsId) params.set('ws', wsId)
    if (status) params.set('status', status)
    const query = params.toString()
    return '/storage' + (query ? '?' + query : '')
  }

  if (health.total === 0) return null

  const items: HealthItem[] = [
    {
      key: 'healthy',
      icon: (
        <IconCircleCheck
          className="size-4.5 text-[#08794F] dark:text-[#6EDBB1]"
          aria-hidden="true"
        />
      ),
      label: plural(health.healthy, 'healthy account'),
      tone: 'text-[#14243D] dark:text-foreground',
      href: link('healthy'),
    },
  ]
  if (health.needSignIn > 0)
    items.push({
      key: 'signin',
      icon: <IconKey className="size-4.5" aria-hidden="true" />,
      label: `${health.needSignIn} need sign-in`,
      tone: 'text-[#BE3A31] dark:text-[#FF9E96]',
      href: link(signInStatuses.join(',')),
    })
  if (health.nearCapacity > 0)
    items.push({
      key: 'near',
      icon: <IconAlertTriangle className="size-4.5" aria-hidden="true" />,
      label: `${health.nearCapacity} near capacity`,
      tone: 'text-[#A15A04] dark:text-[#FFCB83]',
      href: link('near'),
    })
  if (health.failed > 0)
    items.push({
      key: 'failed',
      icon: <IconAlertTriangle className="size-4.5" aria-hidden="true" />,
      label: `${health.failed} with errors`,
      tone: 'text-[#BE3A31] dark:text-[#FF9E96]',
      href: link('error'),
    })

  return (
    <section
      aria-label="Account health"
      className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border bg-card px-4 py-3.5 md:px-5"
    >
      <h2 className="text-[17px] font-extrabold text-[#14243D] dark:text-foreground">
        Account health
      </h2>
      <span aria-hidden="true" className="hidden h-5 w-px bg-border md:block" />
      <ul className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1.5">
        {items.map((item) => (
          <li key={item.key} className="min-w-0">
            <Link
              {...hrefToLocation(item.href)}
              className={cn(
                'group inline-flex items-center gap-1.5 rounded-md text-[15px] font-bold whitespace-nowrap hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                item.tone
              )}
            >
              {item.icon}
              <span>{item.label}</span>
              <IconChevronRight
                aria-hidden="true"
                className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5"
              />
            </Link>
          </li>
        ))}
      </ul>
      <Link
        {...hrefToLocation(link())}
        className="ms-auto inline-flex items-center gap-1.5 rounded-md text-sm font-extrabold text-[#0067BB] dark:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        View all {plural(health.total, 'account')}
        <IconChevronRight aria-hidden="true" className="size-4" />
      </Link>
    </section>
  )
}
