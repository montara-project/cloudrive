import { hrefToLocation } from '@cloudrive/shared/lib'
import { Skeleton } from '@cloudrive/shared/ui'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Cloud } from 'lucide-react'

import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { useAccountLinks } from '../use-account-links'

export default function NavStorageCard() {
  const { wsId, orgId } = useWorkspaceContext()
  const { loading, failed, links } = useAccountLinks(wsId)

  if (!wsId) return null

  const total = links.length
  const connected = links.filter((item) => item.href !== '/storage').length
  const params = new URLSearchParams()
  if (orgId) params.set('org', orgId)
  params.set('ws', wsId)
  const href = `/storage?${params.toString()}`

  const heading = failed
    ? 'Status unavailable'
    : total === 0
      ? 'No accounts connected'
      : connected === total
        ? total === 1
          ? '1 account connected'
          : `${total} accounts connected`
        : `${connected} of ${total} connected`

  const actionLabel = total === 0 ? 'Connect an account' : 'Manage accounts'

  return (
    <Link
      {...hrefToLocation(href)}
      className="flex items-center gap-[11px] rounded-[12px] border border-[#E1E6EA] bg-white p-3 font-nunito transition-colors hover:border-[#C2D4E8] hover:bg-[#F5F9FF] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-md:min-h-[44px] dark:border-[#243248] dark:bg-[#131B2B] dark:hover:border-[#344A68] dark:hover:bg-[#1A263B]"
    >
      <span
        aria-hidden="true"
        className="flex size-[34px] shrink-0 items-center justify-center rounded-[10px] bg-[#EBF4FF] text-[#006ABF] dark:bg-[#14294A] dark:text-[#7EC0FF]"
      >
        <Cloud className="size-[19px]" strokeWidth={2} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 leading-tight">
        {loading ? (
          <>
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-3 w-24" />
          </>
        ) : (
          <>
            <span className="truncate text-[13px] font-extrabold text-[#14243C] dark:text-[#EEF2F7]">
              {heading}
            </span>
            <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[#006ABF] dark:text-[#7EC0FF]">
              <span className="truncate">{actionLabel}</span>
              <ArrowRight className="size-3 shrink-0" aria-hidden="true" />
            </span>
          </>
        )}
      </span>
    </Link>
  )
}
