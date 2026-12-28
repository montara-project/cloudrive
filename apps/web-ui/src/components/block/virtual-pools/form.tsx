import { SimpleAlertScrollableDialogForm } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { axiosErrorMessage } from '@cloudrive/shared/lib'
import { toast } from 'sonner'

import type { VirtualPolicy, VirtualPool } from '@/lib/api/models/virtual-pools'

import { useAccountLinks } from '@/components/layout/use-account-links'
import {
  virtualPoolBody,
  virtualPoolForm,
  VirtualPoolFormSchema,
} from '@/lib/api/dtos/virtual-pools'
import { useVirtualPoolMutations } from '@/lib/api/queries/virtual-pools'

import { MembersField } from './members-field'
import { MANAGED_FILES_WARNING, memberName, policies } from './model'
import { RulesField } from './rules-field'

export type AccountOption = {
  id: string
  name: string
  slug?: string
  brand?: string
  provider?: string
}

function usePoolForm(pool: VirtualPool | undefined, save: (form: FormValues) => Promise<void>) {
  return useAppForm({
    defaultValues: virtualPoolForm(pool),
    validators: { onSubmit: VirtualPoolFormSchema },
    onSubmit: ({ value }) => save(value),
  })
}
type FormValues = ReturnType<typeof virtualPoolForm>
export type PoolForm = ReturnType<typeof usePoolForm>

/** Creates a pool, or edits the given one. */
export function VirtualPoolDialog({
  wsId,
  pool,
  close,
  saved,
}: {
  wsId: string
  pool?: VirtualPool
  close: () => void
  saved?: (pool: VirtualPool) => void
}) {
  const { save } = useVirtualPoolMutations(wsId)
  const { links, loading, failed } = useAccountLinks(wsId)
  const form = usePoolForm(pool, async (value) => {
    try {
      const result = await save.mutateAsync({ id: pool?.id, body: virtualPoolBody(value) })
      toast.success(pool ? 'Pool saved' : 'Pool created')
      saved?.(result)
      close()
    } catch {
      // The error is shown in the dialog.
    }
  })
  const active: AccountOption[] = links
    .filter((a) => a.status === 'active')
    .map((a) => ({
      id: a.id,
      name: a.label,
      slug: a.slug,
      brand: a.brand,
      provider: a.providerName,
    }))
  // A disconnected member keeps its files, so it still needs a name here.
  const offline: AccountOption[] = (pool?.members ?? [])
    .filter((m) => !active.some((a) => a.id === m.account_id))
    .map((m) => ({ id: m.account_id, name: memberName(m), slug: m.provider }))
  const accounts = [...active, ...offline]
  return (
    <SimpleAlertScrollableDialogForm
      open
      onOpenChange={(open) => !open && !save.isPending && close()}
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
      title={pool ? `Settings for ${pool.name}` : 'New virtual pool'}
      description={
        pool
          ? 'Changes apply to new files. Stored files stay on their current account.'
          : 'Combine accounts from any provider into one place. A file normally stays on one account. Large S3 multipart uploads can span several.'
      }
      confirmText={pool ? 'Save changes' : 'Create pool'}
      loading={save.isPending}
      size="lg"
    >
      <form.AppField
        name="name"
        children={(field) => <field.TextField label="Pool name" asterisk maxLength={255} />}
      />
      <form.AppField
        name="policy"
        children={(field) => (
          <field.SelectField
            label="How to choose an account"
            options={Object.entries(policies).map(([value, { label }]) => ({ value, label }))}
          />
        )}
      />
      <form.Subscribe
        selector={({ values }) => ({
          policy: values.policy as VirtualPolicy,
          dropsRules: values.policy !== 'rules' && values.rules.length > 0,
        })}
        children={({ policy, dropsRules }) => (
          <p className="text-xs text-muted-foreground">
            {policies[policy].description}
            {dropsRules && ' Saving removes the rules of this pool.'}
          </p>
        )}
      />
      <MembersField
        wsId={wsId}
        pool={pool}
        form={form}
        accounts={accounts}
        loading={loading}
        failed={failed}
      />
      <form.Subscribe
        selector={({ values }) => values.policy === 'rules'}
        children={(on) => on && <RulesField form={form} accounts={accounts} />}
      />
      <p className="rounded-lg border p-3 text-xs">{MANAGED_FILES_WARNING}</p>
      {save.isError && (
        <p role="alert" className="text-sm text-destructive wrap-anywhere">
          {axiosErrorMessage(save.error)}
        </p>
      )}
    </SimpleAlertScrollableDialogForm>
  )
}
