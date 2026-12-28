import { SimpleAlertScrollableDialogForm } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { toast } from 'sonner'

import {
  policyBody,
  policyForm,
  PolicyFormSchema,
  type BalancePolicy,
} from '@/lib/api/dtos/manager-balance'
import { useBalanceMutations } from '@/lib/api/queries/manager-balance'

const whole = { decimalScale: 0, allowNegative: false } as const

export default function PolicyDialog({
  wsId,
  policy,
  accounts,
  close,
}: {
  wsId: string
  policy: BalancePolicy
  accounts: BalancePolicy[]
  close: () => void
}) {
  const { savePolicy } = useBalanceMutations(wsId)
  const form = useAppForm({
    defaultValues: policyForm(policy),
    validators: { onSubmit: PolicyFormSchema },
    onSubmit: async ({ value }) => {
      try {
        await savePolicy.mutateAsync({ account: policy.account_id, body: policyBody(value) })
        toast.success('Rule saved')
        close()
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  const destinations = accounts
    .filter((account) => account.account_id !== policy.account_id)
    .map((account) => ({
      value: account.account_id,
      label: account.account_name || account.email,
      description: account.email,
    }))
  return (
    <SimpleAlertScrollableDialogForm
      open
      onOpenChange={(open) => !open && !savePolicy.isPending && close()}
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
      title={`Rule for ${policy.account_name || policy.email}`}
      description="A rule only creates proposals for you to review. It never moves files by itself."
      confirmText="Save rule"
      loading={savePolicy.isPending}
      size="lg"
    >
      <form.AppField name="enabled">
        {(field) => (
          <field.CheckboxField
            label="Check this account on a schedule"
            onCheckedChange={() => undefined}
          />
        )}
      </form.AppField>
      <div className="grid gap-4 sm:grid-cols-2">
        <form.AppField name="trigger_percent">
          {(field) => <field.NumberField label="Start when used space reaches (%)" {...whole} />}
        </form.AppField>
        <form.AppField name="target_percent">
          {(field) => <field.NumberField label="Bring it down to (%)" {...whole} />}
        </form.AppField>
        <form.AppField name="interval_hours">
          {(field) => <field.NumberField label="Hours between checks" {...whole} />}
        </form.AppField>
        <form.AppField name="max_items">
          {(field) => <field.NumberField label="Most files per proposal" {...whole} />}
        </form.AppField>
        <form.AppField name="min_size_mb">
          {(field) => <field.NumberField label="Smallest file (MB)" {...whole} />}
        </form.AppField>
        <form.AppField name="min_age_days">
          {(field) => <field.NumberField label="Days since last change" {...whole} />}
        </form.AppField>
      </div>
      <form.AppField name="shared_files">
        {(field) => (
          <field.SelectField
            label="Shared files"
            options={[
              { value: 'ownership', label: 'Suggest an ownership transfer' },
              { value: 'copy', label: 'Move within the same shared folder' },
              { value: 'skip', label: 'Leave them out' },
            ]}
          />
        )}
      </form.AppField>
      <form.Subscribe selector={(state) => state.values.shared_files}>
        {(value) =>
          value === 'copy' && (
            <p className="text-sm text-muted-foreground">
              Moved files get a new link. People added to the file itself, not to the folder, lose
              access.
            </p>
          )
        }
      </form.Subscribe>
      {destinations.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="font-medium">Destination accounts</legend>
          <p className="text-sm text-muted-foreground">Select none to allow any account.</p>
          <form.AppField name="destination_account_ids">
            {(field) => <field.CheckboxGroupField options={destinations} />}
          </form.AppField>
        </fieldset>
      )}
    </SimpleAlertScrollableDialogForm>
  )
}
