import { SimpleAlertScrollableDialogForm } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { toast } from 'sonner'

import {
  limitsBody,
  limitsForm,
  LimitsFormSchema,
  type CapacityAccount,
} from '@/lib/api/dtos/manager-capacity'
import { useCapacityMutations } from '@/lib/api/queries/manager-capacity'

const whole = { decimalScale: 0, allowNegative: false } as const

export default function LimitsDialog({
  wsId,
  account,
  close,
}: {
  wsId: string
  account: CapacityAccount
  close: () => void
}) {
  const { save } = useCapacityMutations(wsId)
  const google = account.provider === 'google_drive'
  const form = useAppForm({
    defaultValues: limitsForm(account),
    validators: { onSubmit: LimitsFormSchema },
    onSubmit: async ({ value }) => {
      try {
        await save.mutateAsync({ account: account.account_id, body: limitsBody(value) })
        toast.success('Limits saved')
        close()
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  return (
    <SimpleAlertScrollableDialogForm
      open
      onOpenChange={(open) => !open && !save.isPending && close()}
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
      title={`Limits for ${account.name || account.email}`}
      description={
        google
          ? 'Reserved space is kept free for Gmail and Photos. Uploads to virtual drives never use it.'
          : 'Uploads to virtual drives never use reserved space.'
      }
      confirmText="Save limits"
      loading={save.isPending}
      size="lg"
    >
      <form.AppField name="use_default">
        {(field) => (
          <field.CheckboxField
            label={`Use the default reserve (${google ? '3 GB' : 'none'})`}
            onCheckedChange={() => undefined}
          />
        )}
      </form.AppField>
      <form.Subscribe selector={(state) => state.values.use_default}>
        {(standard) =>
          !standard && (
            <form.AppField name="reserve_gb">
              {(field) => <field.NumberField label="Reserve (GB)" allowNegative={false} />}
            </form.AppField>
          )
        }
      </form.Subscribe>
      <div className="grid gap-4 sm:grid-cols-3">
        <form.AppField name="target_percent">
          {(field) => <field.NumberField label="Target (%)" {...whole} />}
        </form.AppField>
        <form.AppField name="warning_percent">
          {(field) => <field.NumberField label="Warning (%)" {...whole} />}
        </form.AppField>
        <form.AppField name="critical_percent">
          {(field) => <field.NumberField label="Critical (%)" {...whole} />}
        </form.AppField>
      </div>
    </SimpleAlertScrollableDialogForm>
  )
}
