import { useAppForm } from '@cloudrive/shared/hooks'
import { formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  Input,
  Button,
  BusyLabel,
} from '@cloudrive/shared/ui'
import { IconCheck, IconCircleCheck, IconAlertTriangle } from '@tabler/icons-react'
import { toast } from 'sonner'

import {
  limitsBody,
  limitsForm,
  LimitsFormSchema,
  type CapacityAccount,
} from '@/lib/api/dtos/manager-capacity'
import { useCapacityMutations } from '@/lib/api/queries/manager-capacity'

import { accountLabel, ProviderLogo } from './manager-account'
import { defaultReserve, reservePreview } from './reserve-preview'

export default function LimitsDialog({
  wsId,
  all,
  account,
  close,
}: {
  wsId: string
  all: CapacityAccount[]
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
  const standard = defaultReserve(account)
  const busy = save.isPending
  const fields = {
    target_percent: 'Target',
    warning_percent: 'Warning',
    critical_percent: 'Critical',
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) close()
      }}
    >
      <DialogContent
        showCloseButton={!busy}
        className="scrollbar-seamless max-h-[calc(100dvh-24px)] w-[calc(100%-24px)] max-w-[632px] overflow-y-auto rounded-[20px] p-0 font-nunito text-sm text-[#14243c] [--muted-foreground:#465f7c] sm:rounded-[20px] dark:text-foreground dark:[--muted-foreground:#cbd5e1] [&>button]:end-3 [&>button]:top-3 [&>button]:grid [&>button]:size-11 [&>button]:place-items-center"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void form.handleSubmit()
          }}
          className="min-w-0"
        >
          <div className="space-y-5 p-4 sm:px-7 sm:py-6">
            <DialogTitle className="pr-8 text-2xl font-black wrap-anywhere">
              Limits for {accountLabel(account)}
            </DialogTitle>
            <DialogDescription className="flex flex-wrap items-center gap-2 wrap-anywhere">
              <ProviderLogo slug={account.provider} />
              {account.email}
              <strong className="ml-auto text-foreground">
                {account.used_bytes === null
                  ? 'Not measured'
                  : formatBytes(account.used_bytes) +
                    (account.total_bytes !== null
                      ? ' of ' + formatBytes(account.total_bytes)
                      : '') +
                    ' used'}
              </strong>
            </DialogDescription>
            <form.Subscribe selector={(s) => s.values}>
              {(values) => {
                const preview = reservePreview(account, all, values)
                const blocked = preview && preview.remaining <= 0
                const t = Number(values.target_percent),
                  w = Number(values.warning_percent),
                  c = Number(values.critical_percent)
                return (
                  <>
                    <fieldset disabled={busy} className="min-w-0 space-y-3">
                      <legend className="text-base font-extrabold">Reserved space</legend>
                      <p className="text-muted-foreground">
                        Virtual drive uploads leave this space free
                        {google ? ' for Gmail and Google Photos' : ''}.
                      </p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {[true, false].map((isDefault) => (
                          <div
                            key={String(isDefault)}
                            className={
                              'flex h-14 items-center gap-2 rounded-xl border px-3 ' +
                              (values.use_default === isDefault
                                ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-500 dark:bg-blue-950 dark:text-blue-100'
                                : '')
                            }
                          >
                            <label className="flex flex-1 cursor-pointer items-center gap-2 font-extrabold">
                              <input
                                type="radio"
                                name="reserve"
                                className="size-4 accent-[#0078d4]"
                                checked={values.use_default === isDefault}
                                onChange={() => form.setFieldValue('use_default', isDefault)}
                              />
                              {isDefault ? 'Default' : 'Custom'}
                            </label>
                            {isDefault ? (
                              <span>{standard ? formatBytes(standard) : '0 GB'}</span>
                            ) : (
                              <form.Field name="reserve_gb">
                                {(field) => (
                                  <div className="relative w-28">
                                    <Input
                                      aria-label="Custom reserve in GB"
                                      inputMode="decimal"
                                      className="h-9 rounded-lg border-border pr-9 shadow-none"
                                      disabled={values.use_default}
                                      value={field.state.value}
                                      onChange={(e) => field.handleChange(e.target.value)}
                                    />
                                    <span className="absolute top-2 right-2 text-muted-foreground">
                                      GB
                                    </span>
                                  </div>
                                )}
                              </form.Field>
                            )}
                          </div>
                        ))}
                      </div>
                    </fieldset>
                    {preview && (
                      <div
                        role="status"
                        className={
                          'flex items-center gap-3 rounded-xl p-4 ' +
                          (blocked
                            ? 'bg-orange-50 text-amber-900 dark:bg-orange-950 dark:text-amber-200'
                            : 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200')
                        }
                      >
                        {blocked ? (
                          <IconAlertTriangle className="shrink-0" size={19} />
                        ) : (
                          <IconCircleCheck className="shrink-0" size={19} />
                        )}
                        <div>
                          <strong>
                            {blocked
                              ? 'Uploads are blocked'
                              : formatBytes(preview.remaining) + ' will be available for uploads'}
                          </strong>
                          <p className="mt-1">
                            {blocked
                              ? 'Only ' +
                                formatBytes(account.free_bytes) +
                                ' is free. Free up more than ' +
                                formatBytes(-preview.remaining) +
                                ' or lower the reserve to resume uploads.'
                              : 'You have ' +
                                formatBytes(account.free_bytes) +
                                ' free. Saving the ' +
                                formatBytes(preview.reserve) +
                                (values.use_default && !preview.shared ? ' default' : ' reserve') +
                                ' will allow uploads' +
                                (preview.critical
                                  ? ', but this account will still be at or above the critical level.'
                                  : '.')}
                            {preview.shared &&
                              ' Another connection sets a higher reserve. This preview is an estimate.'}
                            {account.pending_bytes > 0 && ' Pending uploads are included.'}
                          </p>
                        </div>
                      </div>
                    )}
                    <fieldset className="min-w-0 space-y-3 border-t pt-4" disabled={busy}>
                      <h3 className="text-base font-extrabold">Usage thresholds</h3>
                      <div className="grid grid-cols-3 gap-3">
                        {(Object.keys(fields) as (keyof typeof fields)[]).map((k) => (
                          <form.Field name={k} key={k}>
                            {(field) => (
                              <label className="min-w-0 font-bold">
                                {fields[k]}
                                <span className="relative mt-1 block">
                                  <Input
                                    inputMode="numeric"
                                    className="h-11 rounded-xl border-border pr-6 shadow-none"
                                    value={field.state.value}
                                    onChange={(e) => field.handleChange(e.target.value)}
                                  />
                                  <span className="absolute top-3 right-2 text-muted-foreground">
                                    %
                                  </span>
                                </span>
                              </label>
                            )}
                          </form.Field>
                        ))}
                      </div>
                      {t > 0 && t < w && w < c && c <= 100 && (
                        <div
                          className="flex h-2 overflow-hidden rounded-full bg-red-500"
                          aria-hidden
                        >
                          <span className="bg-[#218de4]" style={{ width: t + '%' }} />
                          <span className="bg-blue-300" style={{ width: w - t + '%' }} />
                          <span className="bg-amber-400" style={{ width: c - w + '%' }} />
                        </div>
                      )}
                      <p className="text-[13px] text-muted-foreground">
                        Set the target below the warning level and the warning below the critical
                        level.
                      </p>
                    </fieldset>
                  </>
                )
              }}
            </form.Subscribe>
            <form.Subscribe selector={(s) => s.submissionAttempts > 0}>
              {(submitted) =>
                submitted ? (
                  <form.Subscribe selector={(s) => s.values}>
                    {(v) => {
                      const result = LimitsFormSchema.safeParse(v)
                      return result.success ? null : (
                        <p role="alert" className="text-destructive">
                          {result.error.issues[0].message}
                        </p>
                      )
                    }}
                  </form.Subscribe>
                ) : null
              }
            </form.Subscribe>
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t bg-muted/40 px-5 py-5 sm:px-7">
            <Button
              variant="outline"
              type="button"
              className="h-11 rounded-full border-border px-5 shadow-none"
              disabled={busy}
              onClick={close}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="h-11 rounded-full bg-[#0078d4] px-5 font-bold text-white hover:bg-blue-700"
              disabled={busy}
            >
              {busy ? (
                <BusyLabel>Saving…</BusyLabel>
              ) : (
                <>
                  <IconCheck />
                  Save limits
                </>
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
