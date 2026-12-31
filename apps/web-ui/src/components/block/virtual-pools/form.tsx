import { useAppForm } from '@cloudrive/shared/hooks'
import { axiosErrorMessage } from '@cloudrive/shared/lib'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@cloudrive/shared/ui'
import { IconCheck, IconPlus } from '@tabler/icons-react'
import { toast } from 'sonner'

import type { VirtualPolicy, VirtualPool } from '@/lib/api/models/virtual-pools'

import { useAccountLinks } from '@/components/layout/use-account-links'
import {
  virtualPoolBody,
  virtualPoolForm,
  VirtualPoolFormSchema,
} from '@/lib/api/dtos/virtual-pools'
import { useVirtualPoolMutations } from '@/lib/api/queries/virtual-pools'

import SettingsFormDialog, { DialogField } from '../common/settings-form-dialog'
import { inputStyle, PoolInput } from './form-parts'
import { MembersField } from './members-field'
import { MANAGED_FILES_WARNING, memberName, policies } from './model'
import { WarningNote } from './problem'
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
    <SettingsFormDialog
      close={close}
      onSubmit={() => void form.handleSubmit()}
      title={pool ? `Settings for ${pool.name}` : 'New virtual pool'}
      description={
        pool
          ? 'Changes apply to new files. Stored files stay on their current account.'
          : 'Combine accounts from any provider into one place. A file normally stays on one account. Large S3 multipart uploads can span several.'
      }
      submit={
        pool ? (
          <>
            <IconCheck />
            Save changes
          </>
        ) : (
          <>
            <IconPlus />
            Create pool
          </>
        )
      }
      busy={pool ? 'Saving…' : 'Creating…'}
      pending={save.isPending}
    >
      <form.AppField name="name" children={() => <PoolInput label="Pool name" maxLength={255} />} />
      <form.AppField
        name="policy"
        children={(field) => (
          <DialogField
            id="pool-policy"
            label="How to choose an account"
            errors={field.state.meta.errors}
          >
            <Select
              value={field.state.value}
              onValueChange={(value) => field.handleChange(value as VirtualPolicy)}
              indicatorPosition="right"
            >
              <SelectTrigger
                id="pool-policy"
                aria-describedby="pool-policy-detail"
                className={inputStyle}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(policies).map(([value, { label }]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <form.Subscribe
              selector={({ values }) => values.policy !== 'rules' && values.rules.length > 0}
              children={(dropsRules) => (
                <p id="pool-policy-detail" className="text-sm text-muted-foreground">
                  {policies[field.state.value].description}
                  {dropsRules && ' Saving removes the rules of this pool.'}
                </p>
              )}
            />
          </DialogField>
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
      <WarningNote>{MANAGED_FILES_WARNING}</WarningNote>
      {save.isError && (
        <p role="alert" className="text-sm text-destructive wrap-anywhere">
          {axiosErrorMessage(save.error)}
        </p>
      )}
    </SettingsFormDialog>
  )
}
