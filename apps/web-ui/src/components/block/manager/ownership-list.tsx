import { axiosErrorMessage, formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import { Badge, Button, LoadingRows } from '@cloudrive/shared/ui'
import { IconArrowRight, IconFileText, IconUserSearch } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { Ownership } from '@/lib/api/dtos/manager-balance'

import { balanceQueries, useBalanceMutations } from '@/lib/api/queries/manager-balance'

import { ConfirmDialog } from './confirm-dialog'
import { ProviderLogo } from './manager-account'
import { Failure, More, Section, when } from './parts'
import { ownershipStates, reasonText } from './rebalance-model'

export default function OwnershipList({ wsId, owner }: { wsId: string; owner: boolean }) {
  const query = useInfiniteQuery(balanceQueries.ownership(wsId))
  const { acceptOwnership, cancelOwnership, checkOwnership } = useBalanceMutations(wsId)
  const [accepting, setAccepting] = useState<Ownership>()
  const rows = query.data?.pages.flat() ?? []
  const busy = acceptOwnership.isPending || cancelOwnership.isPending || checkOwnership.isPending
  return (
    <Section title="Ownership requests">
      {query.isPending ? (
        <LoadingRows label="Loading ownership requests…" count={2} />
      ) : query.isError && !rows.length ? (
        <Failure error={query.error} retry={() => void query.refetch()} size="section" />
      ) : !rows.length ? (
        <div className="flex items-center gap-[18px] rounded-[15px] border border-[#dfe7f0] p-[26px_28px] dark:border-border">
          <span className="grid size-12 shrink-0 place-items-center rounded-[14px] bg-[#eaf4ff] text-[#006dc5] dark:bg-[#14294a] dark:text-[#7db9ff]">
            <IconUserSearch size={24} />
          </span>
          <div className="min-w-0 space-y-1">
            <p className="text-[17px] font-extrabold text-foreground">No ownership requests yet</p>
            <p className="text-[15px] font-semibold text-muted-foreground">
              When reviewing a proposal, you can request an ownership change for eligible files to
              keep their original links.
            </p>
          </div>
        </div>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {rows.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
              <IconFileText className="text-primary" />
              <div className="min-w-0 flex-1 basis-52">
                <p className="font-medium wrap-anywhere">{item.name}</p>
                <p className="text-xs text-muted-foreground wrap-anywhere">
                  Requested {when(item.created_at)}
                </p>
                {item.reason && <p className="text-xs wrap-anywhere">{reasonText(item.reason)}</p>}
              </div>
              <div className="mr-auto flex flex-wrap items-center gap-2 wrap-anywhere">
                <ProviderLogo slug="google_drive" />
                {item.source_name}
                <IconArrowRight size={16} />
                <ProviderLogo slug="google_drive" />
                {item.destination_name}
              </div>
              <Badge
                size="md"
                appearance="light"
                variant={
                  item.state === 'completed'
                    ? 'success'
                    : item.state === 'failed'
                      ? 'destructive'
                      : item.state === 'pending'
                        ? 'warning'
                        : 'secondary'
                }
              >
                {ownershipStates[item.state]}
              </Badge>
              {owner && ['requesting', 'accepting', 'canceling'].includes(item.state) && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  aria-label={`Check ownership of ${item.name}`}
                  onClick={() => checkOwnership.mutate(item.id, { onError: toastAxiosError })}
                >
                  Check status
                </Button>
              )}
              {owner && item.state === 'pending' && (
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    aria-label={`Accept ownership of ${item.name}`}
                    onClick={() => setAccepting(item)}
                  >
                    Accept
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busy}
                    aria-label={`Cancel ownership request for ${item.name}`}
                    onClick={() => cancelOwnership.mutate(item.id, { onError: toastAxiosError })}
                  >
                    Cancel request
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <More query={query} />
      {accepting && (
        <ConfirmDialog
          title="Accept ownership?"
          description={`${accepting.destination_name} becomes the owner of ${accepting.name}. It will use ${formatBytes(accepting.size_bytes)} of that account's storage.`}
          confirmText="Accept ownership"
          pending={acceptOwnership.isPending}
          close={() => {
            setAccepting(undefined)
            acceptOwnership.reset()
          }}
          onConfirm={() =>
            acceptOwnership.mutate(accepting.id, { onSuccess: () => setAccepting(undefined) })
          }
        >
          {acceptOwnership.isError && (
            <p role="alert">{axiosErrorMessage(acceptOwnership.error)}</p>
          )}
        </ConfirmDialog>
      )}
    </Section>
  )
}
