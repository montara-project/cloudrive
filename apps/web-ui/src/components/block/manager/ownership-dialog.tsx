import { SimpleDialog } from '@cloudrive/shared/block'
import { axiosErrorMessage, formatBytes } from '@cloudrive/shared/lib'
import { Button, LoadingRows } from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type { OwnershipResult, ProposalItem } from '@/lib/api/dtos/manager-balance'

import { balanceQueries, useBalanceMutations } from '@/lib/api/queries/manager-balance'

import { ConfirmDialog } from './confirm-dialog'
import { count, Failure } from './parts'
import { reasonText } from './rebalance-model'

export default function OwnershipDialog({
  wsId,
  source,
  items,
  close,
}: {
  wsId: string
  source: { id: string; name: string }
  items: ProposalItem[]
  close: () => void
}) {
  const destination = items[0].destination_name
  const [problems, setProblems] = useState<OwnershipResult[]>()
  const [body] = useState({
    source_account_id: source.id,
    destination_account_id: items[0].destination_account_id,
    file_ids: items.map((item) => item.file_id),
  })
  const preview = useQuery(balanceQueries.ownershipPreview(wsId, body))
  const { requestOwnership } = useBalanceMutations(wsId)
  const allowed = preview.data?.filter((item) => item.allowed) ?? []
  if (problems)
    return (
      <SimpleDialog
        open
        onOpenChange={(open) => !open && close()}
        title="Some requests were not confirmed"
        description="Check each file before you try again."
      >
        <ul
          role="alert"
          className="scrollbar-seamless max-h-60 divide-y overflow-y-auto rounded-[11px] border border-border"
        >
          {problems.map((problem) => (
            <li key={problem.file_id} className="p-2 wrap-anywhere">
              <p className="font-medium">
                {items.find((item) => item.file_id === problem.file_id)?.name}
              </p>
              <p className="text-xs">{reasonText(problem.reason) || 'The change was not made.'}</p>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex justify-end">
          <Button
            type="button"
            variant="primary"
            className="h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white shadow-none hover:bg-[#0069BF] sm:h-[42px]"
            onClick={close}
          >
            Close
          </Button>
        </div>
      </SimpleDialog>
    )
  return (
    <ConfirmDialog
      title="Transfer ownership?"
      description={`${destination} will own the files and their storage. ${source.name} keeps edit access.`}
      phrase="TRANSFER OWNERSHIP"
      confirmText={`Transfer ${count(allowed.length, 'file')}`}
      destructive
      pending={requestOwnership.isPending}
      disabled={!allowed.length || preview.isFetching || preview.isError}
      close={close}
      onConfirm={() =>
        requestOwnership.mutate(
          { ...body, file_ids: allowed.map((item) => item.file_id) },
          {
            onSuccess: (result) => {
              const failed = result.filter((item) => !item.ok)
              const sent = result.length - failed.length
              if (sent) toast.success(`Ownership requests sent for ${count(sent, 'file')}`)
              if (failed.length) setProblems(failed)
              else close()
            },
          }
        )
      }
    >
      {preview.isPending ? (
        <LoadingRows label="Checking files…" count={2} />
      ) : preview.isError ? (
        <Failure error={preview.error} retry={() => void preview.refetch()} />
      ) : (
        <ul className="scrollbar-seamless max-h-52 divide-y overflow-y-auto rounded-[11px] border border-border">
          {preview.data.map((item) => (
            <li key={item.file_id} className="p-2">
              <p className="font-medium wrap-anywhere">{item.name}</p>
              <p className="text-xs text-muted-foreground wrap-anywhere">
                {formatBytes(item.size_bytes)} ·{' '}
                {!item.allowed
                  ? `Not included: ${reasonText(item.reason) || 'not allowed'}`
                  : item.mode === 'offer'
                    ? 'Needs a separate acceptance below'
                    : 'Changes immediately'}
              </p>
            </li>
          ))}
        </ul>
      )}
      {requestOwnership.isError && <p role="alert">{axiosErrorMessage(requestOwnership.error)}</p>}
    </ConfirmDialog>
  )
}
