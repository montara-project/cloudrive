import { SimpleAlertScrollableDialogForm } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button, Spinner } from '@cloudrive/shared/ui'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import type { Pool, PoolCandidate, PoolSuggestion } from '@/lib/api/models/pools'

import { CreatePoolSchema, type CreatePoolDto } from '@/lib/api/dtos/pools'
import { poolQueries, usePoolMutations } from '@/lib/api/queries/pools'

import { PoolFolderPicker } from './pool-folder-picker'
import { accountLabel, canJoin, formatOwnerLabel, memberStatus } from './pool-model'
import { Notice } from './pool-parts'

const space = (a: PoolCandidate) =>
  a.free_bytes === null ? 'Limit not reported' : `${formatBytes(a.free_bytes)} free`

export const memberOption = (a: PoolCandidate) => ({
  value: a.account_id,
  label: accountLabel(a),
  description: space(a),
})

type Props = {
  wsId: string
  initialCandidate?: Pick<PoolSuggestion, 'folder_id' | 'name' | 'owner'>
  close: () => void
  created: (pool: Pool) => void
}

export function PoolCreate({ wsId, initialCandidate, close, created }: Props) {
  const client = useQueryClient()
  const { create } = usePoolMutations(wsId)
  const [manual, setManual] = useState(!initialCandidate)
  const autoChecked = useRef(false)
  const form = useAppForm({
    defaultValues: {
      folder: initialCandidate?.folder_id ?? '',
      name: initialCandidate?.name ?? '',
      owner_account_id: '',
      member_account_ids: [],
    } as CreatePoolDto,
    validators: { onSubmit: CreatePoolSchema },
    onSubmit: async ({ value }) => {
      try {
        created(await create.mutateAsync(value))
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  const check = useMutation({
    mutationFn: (folder: string) => client.fetchQuery(poolQueries.discover(wsId, folder)),
    onSuccess: (found) => {
      const owners = found.accounts.filter((a) => a.eligible_owner)
      form.setFieldValue('name', found.folder_name)
      form.setFieldValue('owner_account_id', owners.length === 1 ? owners[0].account_id : '')
      form.setFieldValue('member_account_ids', [])
    },
  })
  const mutateCheck = check.mutate
  useEffect(() => {
    if (!initialCandidate || autoChecked.current) return
    autoChecked.current = true
    mutateCheck(initialCandidate.folder_id)
  }, [initialCandidate, mutateCheck])
  const pick = (folder: string) => {
    form.setFieldValue('folder', folder)
    check.mutate(folder)
  }
  const switchToManual = () => {
    setManual(true)
    check.reset()
    form.setFieldValue('folder', '')
    form.setFieldValue('name', '')
    form.setFieldValue('owner_account_id', '')
    form.setFieldValue('member_account_ids', [])
  }
  const found = check.data
  const owners = found?.accounts.filter((a) => a.eligible_owner) ?? []
  const members = found?.accounts.filter(canJoin) ?? []
  const others = found?.accounts.filter((a) => !a.eligible_owner && !canJoin(a)) ?? []
  return (
    <SimpleAlertScrollableDialogForm
      open
      onOpenChange={(open) => !open && close()}
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
      title={initialCandidate && !manual ? 'Review storage pool' : 'New storage pool'}
      description="Choose a Google Drive folder that one account owns and shares with your other accounts as Editor. Cloudrive never changes sharing or existing files."
      confirmText="Create pool"
      loading={create.isPending}
      disabled={!owners.length}
      size="lg"
    >
      {!manual && initialCandidate ? (
        <div className="space-y-2 rounded-xl border bg-muted/30 p-3 text-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <p className="font-medium wrap-anywhere">
                {found?.folder_name || initialCandidate.name}
              </p>
              {initialCandidate.owner && (
                <p className="text-xs text-muted-foreground wrap-anywhere">
                  Owned by {formatOwnerLabel(initialCandidate.owner)}
                </p>
              )}
              <a
                href={
                  'https://drive.google.com/drive/folders/' +
                  encodeURIComponent(initialCandidate.folder_id)
                }
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-primary underline-offset-4 hover:underline"
              >
                Open in Google Drive
              </a>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={switchToManual}>
              Use a different folder
            </Button>
          </div>
          {check.isPending && <BusyLabel>Checking live access across accounts…</BusyLabel>}
        </div>
      ) : (
        <>
          <form.AppField
            name="folder"
            children={(field) => (
              <field.TextField
                label="Google Drive folder link or ID"
                placeholder="https://drive.google.com/drive/folders/…"
                asterisk
                autoComplete="off"
                disabled={check.isPending}
                onChange={() => check.reset()}
              />
            )}
          />
          <form.Subscribe
            selector={(state) => state.values.folder.trim()}
            children={(folder) => (
              <Button
                type="button"
                variant="outline"
                disabled={!folder || check.isPending}
                onClick={() => pick(folder)}
              >
                {check.isPending && <Spinner />}
                Check folder
              </Button>
            )}
          />
          {!found && <PoolFolderPicker wsId={wsId} disabled={check.isPending} pick={pick} />}
        </>
      )}
      {check.isError && (
        <Notice error={check.error} retry={() => check.mutate(form.state.values.folder.trim())} />
      )}
      {found && !owners.length && (
        <p role="alert">
          No connected account owns this folder. Connect the owner’s Google account, or choose a
          folder in its My Drive.
        </p>
      )}
      {owners.length > 0 && (
        <>
          <form.AppField
            name="name"
            children={(field) => <field.TextField label="Pool name" asterisk maxLength={100} />}
          />
          <form.AppField
            name="owner_account_id"
            children={(field) => (
              <field.SelectField
                label="Owner account"
                placeholder="Select the owner account"
                asterisk
                className="h-auto min-h-10 min-w-0 py-2 text-left [&>span]:line-clamp-none [&>span]:whitespace-normal [&>span]:wrap-anywhere"
                options={owners.map((a) => ({
                  value: a.account_id,
                  label: `${accountLabel(a)} · ${space(a)}`,
                }))}
              />
            )}
          />
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Accounts to add</legend>
            {members.length ? (
              <form.AppField
                name="member_account_ids"
                children={(field) => (
                  <field.CheckboxGroupField options={members.map(memberOption)} />
                )}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                No other connected account can edit this folder yet.
              </p>
            )}
          </fieldset>
        </>
      )}
      {others.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer py-1">
            {others.length} {others.length === 1 ? 'account' : 'accounts'} cannot be added
          </summary>
          <ul className="mt-1 space-y-1 text-muted-foreground">
            {others.map((a) => (
              <li key={a.account_id} className="wrap-anywhere">
                {accountLabel(a)} ·{' '}
                {a.duplicate_of
                  ? 'Same Google account as another one here'
                  : a.status === 'ok'
                    ? 'Not eligible'
                    : memberStatus[a.status]}
              </li>
            ))}
          </ul>
        </details>
      )}
    </SimpleAlertScrollableDialogForm>
  )
}
