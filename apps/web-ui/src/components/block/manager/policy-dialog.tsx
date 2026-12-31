import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import {
  Checkbox,
  FieldError,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from '@cloudrive/shared/ui'
import { IconCheck, IconInfoCircle } from '@tabler/icons-react'
import { toast } from 'sonner'

import {
  policyBody,
  policyForm,
  PolicyFormSchema,
  type BalancePolicy,
} from '@/lib/api/dtos/manager-balance'
import { useBalanceMutations } from '@/lib/api/queries/manager-balance'

import SettingsFormDialog, { control, DialogField } from '../common/settings-form-dialog'
import { ProviderLogo } from './manager-account'

const sections = [
  {
    title: 'When to suggest files',
    fields: [
      { name: 'trigger_percent', label: 'Start when used space reaches', unit: '%' },
      { name: 'target_percent', label: 'Bring it down to', unit: '%' },
      { name: 'interval_hours', label: 'Time between checks', unit: 'hours' },
      { name: 'max_items', label: 'Most files per proposal', unit: 'files' },
    ],
  },
  {
    title: 'Which files to suggest',
    fields: [
      { name: 'min_size_mb', label: 'Smallest file', unit: 'MB' },
      { name: 'min_age_days', label: 'Time since last change', unit: 'days' },
    ],
  },
] as const

const sharedFiles = {
  ownership: 'Suggest an ownership transfer',
  copy: 'Move within the same shared folder',
  skip: 'Leave them out',
}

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
  const destinations = accounts.filter((account) => account.account_id !== policy.account_id)
  return (
    <SettingsFormDialog
      title={`Rule for ${policy.account_name || policy.email}`}
      description="A rule only creates proposals for you to review. It never moves files by itself."
      submit={
        <>
          <IconCheck />
          Save rule
        </>
      }
      busy="Saving…"
      pending={savePolicy.isPending}
      close={close}
      onSubmit={form.handleSubmit}
    >
      <form.Field name="enabled">
        {(field) => (
          <label
            htmlFor="rule-enabled"
            className="flex cursor-pointer items-center gap-4 rounded-xl border px-4 py-3.5"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-extrabold">
                Check this account on a schedule
              </span>
              <span id="rule-enabled-detail" className="mt-0.5 block text-sm text-muted-foreground">
                Turn this off to pause checks and keep the rule.
              </span>
            </span>
            <Switch
              id="rule-enabled"
              aria-label="Check this account on a schedule"
              aria-describedby="rule-enabled-detail"
              checked={field.state.value}
              onCheckedChange={field.handleChange}
              className="h-[22px] w-10 data-[state=checked]:bg-[#0078d4] data-[state=unchecked]:bg-[#92a7bf] dark:data-[state=unchecked]:bg-slate-500"
              thumbClassName="size-[18px] bg-white shadow-none data-[state=checked]:translate-x-5"
            />
          </label>
        )}
      </form.Field>
      {sections.map((section) => (
        <section key={section.title} className="space-y-3 border-t pt-[18px]">
          <h3 className="text-base font-extrabold">{section.title}</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            {section.fields.map(({ name, label, unit }) => (
              <form.Field key={name} name={name}>
                {(field) => {
                  const id = 'rule-' + name
                  const errors = field.state.meta.errors
                  return (
                    <DialogField id={id} label={label} errors={errors}>
                      <span className="relative block">
                        <Input
                          id={id}
                          required
                          inputMode="numeric"
                          autoComplete="off"
                          className={control + ' h-[46px] pr-14'}
                          value={field.state.value}
                          aria-invalid={!!errors.length}
                          aria-describedby={id + '-unit' + (errors.length ? ` ${id}-error` : '')}
                          onBlur={field.handleBlur}
                          onChange={(e) => field.handleChange(e.target.value)}
                        />
                        <span
                          id={id + '-unit'}
                          className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground"
                        >
                          {unit}
                        </span>
                      </span>
                    </DialogField>
                  )
                }}
              </form.Field>
            ))}
          </div>
        </section>
      ))}
      <form.Field name="shared_files">
        {(field) => (
          <DialogField id="rule-shared-files" label="Shared files" errors={field.state.meta.errors}>
            <Select
              value={field.state.value}
              onValueChange={(value) => field.handleChange(value as typeof field.state.value)}
              indicatorPosition="right"
            >
              <SelectTrigger id="rule-shared-files" className={control + ' h-[46px]'}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(sharedFiles).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {field.state.value === 'copy' && (
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <IconInfoCircle className="mt-0.5 size-4 shrink-0" />
                Moved files get a new link. People added to the file itself, not to the folder, lose
                access.
              </p>
            )}
          </DialogField>
        )}
      </form.Field>
      {destinations.length > 0 && (
        <form.Field name="destination_account_ids">
          {(field) => (
            <fieldset className="min-w-0 border-t pt-[18px]">
              <legend className="sr-only">Destination accounts</legend>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-extrabold">Destination accounts</h3>
                <span className="text-[13px] font-bold text-primary">
                  {destinations.filter((a) => field.state.value.includes(a.account_id)).length ||
                    'None'}{' '}
                  selected
                </span>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Select none to allow any account.
              </p>
              <div className="mt-3 divide-y overflow-hidden rounded-xl border">
                {destinations.map((account) => {
                  const id = account.account_id
                  const checked = field.state.value.includes(id)
                  return (
                    <label
                      key={id}
                      htmlFor={'rule-destination-' + id}
                      className={
                        'flex min-h-[52px] cursor-pointer items-center gap-3 px-3.5 py-2 hover:bg-primary/[0.08] ' +
                        (checked ? 'bg-primary/[0.05]' : '')
                      }
                    >
                      <Checkbox
                        id={'rule-destination-' + id}
                        size="sm"
                        className="rounded-[4px]"
                        checked={checked}
                        onCheckedChange={(on) =>
                          field.handleChange(
                            on === true
                              ? [...field.state.value, id]
                              : field.state.value.filter((item) => item !== id)
                          )
                        }
                      />
                      <ProviderLogo slug="google_drive" />
                      <span className="min-w-0">
                        <strong className="block truncate text-[14.5px] font-extrabold">
                          {account.account_name || account.email}
                        </strong>
                        {account.account_name && account.account_name !== account.email && (
                          <span className="block truncate text-[13px] text-muted-foreground">
                            {account.email}
                          </span>
                        )}
                      </span>
                    </label>
                  )
                })}
              </div>
              <FieldError errors={field.state.meta.errors} />
            </fieldset>
          )}
        </form.Field>
      )}
    </SettingsFormDialog>
  )
}
