import { useAppForm } from '@cloudrive/shared/hooks'
import { cn, toastAxiosError } from '@cloudrive/shared/lib'
import {
  Button,
  BusyLabel,
  FieldError,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { Tag } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import z from 'zod'

import type { UpdateStorageAccountDto } from '@/lib/api/dtos/storage-account/schema'
import type { Models } from '@/lib/api/models'

import { UpdateStorageAccountSchema } from '@/lib/api/dtos/storage-account/schema'
import { queries } from '@/lib/api/queries'

import { logos } from '../providers/model'
import { cloudDrive } from './cloud-drives'
import { labelStyle, required } from './connection-dialog-field'
import { ConnectionDialogShell } from './connection-dialog-shell'
import { inputStyle } from './connection-fields'
import { ProviderName } from './connection-provider-name'
import { ProviderSetup } from './provider-setup'
import { accountBrand, brandFor, confirmSource, sourceLabel } from './storage-source'

const helpStyle =
  'text-[14.5px] leading-[22px] font-semibold text-[#526781] dark:text-muted-foreground'
const textareaStyle = cn(inputStyle, 'h-auto min-h-30 px-3 py-2.5')
const outlineButtonStyle =
  'h-11 rounded-full border-border px-[18px] font-bold shadow-none sm:h-[42px] sm:text-[14.5px]'

type EditStorageAccountFormProps = {
  wsId: string
  open: boolean
  opener?: Element | null
  onOpenChange: (open: boolean) => void
  provider: Models.Provider
  record: Models.StorageAccount
}

export function EditStorageAccountForm({
  wsId,
  open,
  opener,
  onOpenChange,
  record,
  provider,
}: EditStorageAccountFormProps) {
  const update = useMutation(queries.storageAccounts.update(wsId))
  const rotate = useMutation(queries.storageAccounts.rotate(wsId))
  const authorize = useMutation(queries.storageAccounts.authorizeOAuth())
  const oauth = provider.auth_type === 'oauth2'
  const saving = update.isPending || rotate.isPending
  const [savedOpener] = useState(() => opener ?? document.activeElement)
  const cloud = cloudDrive(accountBrand(record, provider.slug, provider.protocol))
  const initialBrand = brandFor(record.source?.endpoint, record.settings?.brand)
  const [brand, setBrand] = useState(initialBrand)
  const initialSettings = JSON.stringify(record.settings ?? {}, null, 2)
  const defaultValues: z.input<typeof UpdateStorageAccountSchema> = {
    display_name: record.display_name,
    status: record.status as UpdateStorageAccountDto['status'],
    settings: initialSettings,
    credentials: '',
  }
  const form = useAppForm({
    defaultValues,
    validators: {
      onSubmit: UpdateStorageAccountSchema,
      onChange: UpdateStorageAccountSchema,
    },
    onSubmit: async ({ value }) => {
      try {
        const { credentials, settings, ...fields } = UpdateStorageAccountSchema.parse(value)
        const edit = {
          accountId: record.id,
          ...fields,
          ...(brand !== initialBrand
            ? { settings: { ...(settings ?? record.settings), brand } }
            : value.settings !== initialSettings && settings
              ? { settings }
              : {}),
        }
        if (
          !(await confirmSource((confirm_duplicate) =>
            !oauth && credentials
              ? rotate.mutateAsync({
                  ...edit,
                  credentials,
                  confirm_duplicate,
                })
              : update.mutateAsync({ ...edit, confirm_duplicate })
          ))
        )
          return
        toast.success('Storage account updated')
        onOpenChange(false)
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })

  return (
    <ConnectionDialogShell
      onSubmit={(e) => {
        e.preventDefault()
        form.handleSubmit()
      }}
      open={open}
      onOpenChange={(next) => {
        if (next || !saving) onOpenChange(next)
      }}
      opener={savedOpener}
      blockOutsideClick
      wide={provider.protocol === 's3_compatible' || provider.protocol === 'smb'}
      oauth={oauth}
      busy={saving}
      title="Edit storage account"
      description="Update this storage account's name, status and settings."
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => onOpenChange(false)}
            className={outlineButtonStyle}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            aria-busy={saving}
            disabled={saving || authorize.isPending}
            className="h-11 rounded-full bg-[#0078D4] px-[19px] font-extrabold text-white hover:bg-[#0069BF] sm:h-[42px] sm:text-[15px] sm:px-5!"
          >
            {saving ? <BusyLabel>Updating…</BusyLabel> : 'Update'}
          </Button>
        </>
      }
    >
      <fieldset
        disabled={saving}
        className={cn('flex min-w-0 flex-col', oauth ? 'mt-[19px] gap-[19px]' : 'mt-4 gap-4')}
      >
        <div className="flex flex-col gap-2">
          <span className={labelStyle}>Provider</span>
          <div
            className={cn(
              inputStyle,
              'flex h-[50px] items-center border px-[15px] text-left font-bold sm:text-[15px]'
            )}
          >
            <ProviderName
              provider={provider}
              title={
                cloud
                  ? cloud.name +
                    (provider.protocol === 'local'
                      ? ' · Local folder'
                      : provider.protocol === 'smb'
                        ? ' · SMB'
                        : '')
                  : undefined
              }
              logo={cloud ? logos[cloud.kind] : undefined}
            />
          </div>
        </div>
        <form.AppField
          name="display_name"
          children={(field) => (
            <div className="flex min-w-0 flex-col gap-1.5">
              <label className={labelStyle} htmlFor="display_name">
                Display name {required}
              </label>
              <div className="relative flex items-center">
                <Tag
                  className="pointer-events-none absolute left-[13px] size-[17px] text-[#526781] dark:text-muted-foreground"
                  aria-hidden
                />
                <Input
                  id="display_name"
                  name="display_name"
                  value={field.state.value}
                  onChange={(e) => field.handleChange(e.target.value)}
                  onBlur={field.handleBlur}
                  aria-invalid={!!field.state.meta.errors?.length}
                  className={cn(inputStyle, 'pl-10')}
                />
              </div>
              <FieldError errors={field.state.meta.errors} />
            </div>
          )}
        />
        <form.AppField
          name="status"
          children={(field) => (
            <div className="flex min-w-0 flex-col gap-1.5">
              <label className={labelStyle} htmlFor="status">
                Status
              </label>
              <Select
                name="status"
                value={field.state.value}
                onValueChange={(value) => field.handleChange(value as typeof field.state.value)}
                indicatorPosition="right"
              >
                <SelectTrigger
                  id="status"
                  aria-invalid={!!field.state.meta.errors?.length}
                  className={cn(
                    inputStyle,
                    'h-[50px] px-[15px] text-left font-bold data-[state=open]:border-[#0078D4] data-[state=open]:ring-1 data-[state=open]:ring-[#0078D4] [&[data-state=open]>svg]:rotate-180 sm:text-[15px]'
                  )}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent
                  collisionPadding={12}
                  className="w-(--radix-select-trigger-width) rounded-[13px] font-nunito shadow-[0_10px_32px_#0D203C24]"
                >
                  {[
                    { label: 'Active', value: 'active' },
                    { label: 'Pending auth', value: 'pending_auth' },
                    { label: 'Expired', value: 'expired' },
                    { label: 'Revoked', value: 'revoked' },
                    { label: 'Error', value: 'error' },
                  ].map((option) => (
                    <SelectItem
                      key={option.value}
                      value={option.value}
                      className="min-h-[54px] rounded-lg ps-3 text-[15px] font-extrabold"
                    >
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError errors={field.state.meta.errors} />
            </div>
          )}
        />
        {record.source && (
          <p className="text-sm font-semibold text-[#526781] [overflow-wrap:anywhere] dark:text-muted-foreground">
            {sourceLabel(record.source, record.settings?.brand)}
          </p>
        )}
        <ProviderSetup provider={provider} brand={brand} onBrand={setBrand} infoBox />
        <form.AppField
          name="settings"
          children={(field) => (
            <div className="flex min-w-0 flex-col gap-1.5">
              <label className={labelStyle} htmlFor="settings">
                Settings (JSON)
              </label>
              <Textarea
                id="settings"
                name="settings"
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                aria-invalid={!!field.state.meta.errors?.length}
                rows={4}
                className={textareaStyle}
              />
              <FieldError errors={field.state.meta.errors} />
            </div>
          )}
        />
        <p className={helpStyle}>
          Settings are visible to workspace members. Never paste secrets here. Leave blank to keep
          current settings or enter <code>{'{}'}</code> to clear them.
          {provider.protocol === 's3_compatible' &&
            ' Bucket and region here override credentials. To change the endpoint, replace the complete credentials below.'}
          {provider.protocol === 'local' && ' To change the subfolder, replace credentials below.'}
        </p>
        {oauth ? (
          <>
            <p className={helpStyle}>
              Save edits first. Choose the same account when reconnecting.
            </p>
            <Button
              type="button"
              variant="outline"
              disabled={!provider.oauth?.configured || authorize.isPending || update.isPending}
              onClick={() =>
                authorize.mutate(
                  { providerSlug: provider.slug, wsId },
                  { onError: (error) => toastAxiosError(error) }
                )
              }
              className={cn(outlineButtonStyle, 'self-start')}
            >
              {authorize.isPending ? <BusyLabel>Connecting…</BusyLabel> : 'Reconnect'}
            </Button>
          </>
        ) : (
          <>
            <form.AppField
              name="credentials"
              children={(field) => (
                <div className="flex min-w-0 flex-col gap-1.5">
                  <label className={labelStyle} htmlFor="credentials">
                    Replace credentials (JSON)
                  </label>
                  <Textarea
                    id="credentials"
                    name="credentials"
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    aria-invalid={!!field.state.meta.errors?.length}
                    rows={4}
                    placeholder={credentialExamples[provider.protocol]}
                    className={textareaStyle}
                  />
                  <FieldError errors={field.state.meta.errors} />
                </div>
              )}
            />
            <p className={helpStyle}>
              Stored credentials are never shown. Leave blank to keep them unchanged. To replace
              them, enter the complete JSON object, including all required secrets.
            </p>
          </>
        )}
      </fieldset>
    </ConnectionDialogShell>
  )
}

const credentialExamples: Record<string, string> = {
  local: '{"subfolder":"team-documents"}',
  smb: '{"host":"server","share":"media","username":"user","password":"…"}',
  s3_compatible:
    '{"endpoint":"s3.example.org","access_key_id":"…","secret_access_key":"…","bucket":"my-bucket"}',
}
