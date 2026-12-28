import { SimpleAlertScrollableDialogForm } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { axiosErrorMessage } from '@cloudrive/shared/lib'
import { isAxiosError } from 'axios'
import { useRef } from 'react'

import type {
  CreateTransfer,
  FileConflict,
  FolderConflict,
  TransferJob,
  TransferOperation,
} from '@/lib/api/dtos/transfer-center'

import { useTransferMutations } from '@/lib/api/queries/transfer-center'

import {
  blocked,
  count,
  folderRef,
  pathLabel,
  removal,
  speedOptions,
  speedValue,
  type Draft,
} from './model'
import { Space } from './space'
import { totals } from './totals'

const operations = (google: boolean) => [
  { value: 'copy', label: 'Copy', description: 'The originals stay where they are.' },
  {
    value: 'move',
    label: 'Move',
    description: `Each original is ${removal(google)} after its copy is verified.`,
  },
]
const ask = { value: 'ask', label: 'Ask me for each one' }
const skip = { value: 'skip', label: 'Skip it' }
const rename = { value: 'rename', label: 'Keep both, rename the new one' }

export function SetupDialog({
  wsId,
  draft,
  names,
  google,
  close,
  created,
}: {
  wsId: string
  draft: Draft
  names: ReadonlyMap<string, string>
  google: boolean
  close: () => void
  created: (job: TransferJob) => void
}) {
  const { create } = useTransferMutations(wsId)
  // Sending the same form again after a lost reply must find the same job.
  const attempt = useRef({ body: '', key: '' })
  const form = useAppForm({
    defaultValues: {
      operation: draft.operation as string,
      file_conflict: 'ask',
      folder_conflict: 'ask',
      speed: 'none',
    },
    onSubmit: async ({ value }) => {
      const operation = value.operation as TransferOperation
      if (blocked({ ...draft, operation })) return
      const body: Omit<CreateTransfer, 'idempotency_key'> = {
        operation,
        source_account_id: draft.source,
        items: draft.items.map(({ id, key, folder }) => ({ id, key, folder })),
        destination: folderRef(draft.destination),
        file_conflict: value.file_conflict as FileConflict,
        folder_conflict: value.folder_conflict as FolderConflict,
        bandwidth_bps: speedValue(value.speed),
      }
      const text = JSON.stringify(body)
      if (attempt.current.body !== text) attempt.current = { body: text, key: crypto.randomUUID() }
      try {
        created(await create.mutateAsync({ ...body, idempotency_key: attempt.current.key }))
      } catch {
        // The error is shown in the dialog.
      }
    },
  })
  const size = totals(draft.items)
  const lost = isAxiosError(create.error) && !create.error.response
  return (
    <form.Subscribe selector={({ values }) => values.operation}>
      {(operation) => {
        const problem = blocked({ ...draft, operation: operation as TransferOperation })
        return (
          <SimpleAlertScrollableDialogForm
            open
            onOpenChange={(open) => {
              if (!open && !create.isPending) close()
            }}
            onSubmit={(e) => {
              e.preventDefault()
              void form.handleSubmit()
            }}
            title="Transfer files"
            description="Cloudrive checks the files first. Nothing is written until you approve the result."
            confirmText="Check files"
            loading={create.isPending}
            disabled={!!problem}
            size="lg"
          >
            <dl className="grid gap-x-4 gap-y-2 text-sm wrap-anywhere sm:grid-cols-[auto_1fr]">
              <dt className="text-muted-foreground">From</dt>
              <dd>
                {names.get(draft.source) ?? 'Unavailable account'} ·{' '}
                {draft.items.length === 1 ? draft.items[0].name : count(draft.items.length, 'item')}
                {size.text && ` · ${size.text}`}
              </dd>
              <dt className="text-muted-foreground">To</dt>
              <dd>
                {names.get(draft.destination.account)} {pathLabel(draft.destination.trail)}
              </dd>
            </dl>
            <form.AppField
              name="operation"
              children={(field) => <field.RadioGroupField options={operations(google)} />}
            />
            <Space
              wsId={wsId}
              source={draft.source}
              destination={draft.destination.account}
              google={google}
              move={operation === 'move'}
              bytes={size.bytes}
              exact={size.exact}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <form.AppField
                name="file_conflict"
                children={(field) => (
                  <field.SelectField
                    label="If a file already exists"
                    options={[ask, skip, rename]}
                  />
                )}
              />
              <form.AppField
                name="folder_conflict"
                children={(field) => (
                  <field.SelectField
                    label="If a folder already exists"
                    options={[ask, { value: 'merge', label: 'Merge into it' }, skip, rename]}
                  />
                )}
              />
              <form.AppField
                name="speed"
                children={(field) => (
                  <field.SelectField label="Speed limit" options={speedOptions()} />
                )}
              />
            </div>
            {draft.destination.trail.some((crumb) => crumb.shared) && (
              <p className="text-sm">
                The destination is shared. People who can open it will also see these files.
              </p>
            )}
            <p className="text-xs text-muted-foreground">Existing files are never overwritten.</p>
            {(problem || create.isError) && (
              <p role="alert" className="text-sm text-destructive">
                {problem || axiosErrorMessage(create.error)}
                {!problem && lost && ' Trying again will not create a second transfer.'}
              </p>
            )}
          </SimpleAlertScrollableDialogForm>
        )
      }}
    </form.Subscribe>
  )
}
