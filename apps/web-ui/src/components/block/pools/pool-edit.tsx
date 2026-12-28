import { SimpleAlertScrollableDialogForm } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel } from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'

import type { Pool } from '@/lib/api/models/pools'

import { UpdatePoolSchema } from '@/lib/api/dtos/pools'
import { poolQueries, usePoolMutations } from '@/lib/api/queries/pools'

import { memberOption } from './pool-create'
import { accountLabel, canJoin, memberStatus } from './pool-model'
import { Notice } from './pool-parts'

export function PoolEdit({ wsId, pool, close }: { wsId: string; pool: Pool; close: () => void }) {
  const { update } = usePoolMutations(wsId, pool.id)
  const found = useQuery(poolQueries.discover(wsId, pool.folder_id))
  const current = pool.members.filter((m) => m.role === 'member')
  const known = new Set(pool.members.map((m) => m.account_id))
  // Discovery can choose a different connection for an existing member.
  for (const account of found.data?.accounts ?? []) {
    if (account.duplicate_of && known.has(account.account_id)) known.add(account.duplicate_of)
  }
  const options = [
    ...current.map((m) => ({
      value: m.account_id,
      label: accountLabel(m),
      description: memberStatus[m.status],
    })),
    ...(found.data?.accounts ?? [])
      .filter((a) => canJoin(a) && !known.has(a.account_id))
      .map(memberOption),
  ]
  const form = useAppForm({
    defaultValues: { name: pool.name, member_account_ids: current.map((m) => m.account_id) },
    validators: { onSubmit: UpdatePoolSchema },
    onSubmit: async ({ value }) => {
      const before = current.map((m) => m.account_id).sort()
      const same = before.join() === [...value.member_account_ids].sort().join()
      try {
        await update.mutateAsync({
          name: value.name,
          member_account_ids: same ? undefined : value.member_account_ids,
        })
        close()
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  return (
    <SimpleAlertScrollableDialogForm
      open
      onOpenChange={(open) => !open && close()}
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
      title="Edit pool"
      description="Removing an account only stops Cloudrive from using it here. Its files and sharing in Google Drive stay."
      confirmText="Save changes"
      loading={update.isPending}
      size="lg"
    >
      <form.AppField
        name="name"
        children={(field) => <field.TextField label="Pool name" asterisk maxLength={100} />}
      />
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Accounts besides the owner</legend>
        <form.AppField
          name="member_account_ids"
          children={(field) => <field.CheckboxGroupField options={options} />}
        />
        {found.isFetching ? (
          <BusyLabel>Looking for other accounts…</BusyLabel>
        ) : found.isError ? (
          <Notice error={found.error} retry={() => void found.refetch()} />
        ) : (
          !options.length && (
            <p className="text-sm text-muted-foreground">
              No other connected account can edit this folder yet.
            </p>
          )
        )}
      </fieldset>
    </SimpleAlertScrollableDialogForm>
  )
}
