import { useAppForm } from '@cloudrive/shared/hooks'
import { cn, toastAxiosError } from '@cloudrive/shared/lib'
import {
  Button,
  BusyLabel,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { Hash, Info, Tag } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import z from 'zod'

import type { UpdateStorageAccountDto } from '@/lib/api/dtos/storage-account/schema'
import type { Models } from '@/lib/api/models'

import { UpdateStorageAccountSchema } from '@/lib/api/dtos/storage-account/schema'
import { queries } from '@/lib/api/queries'

import { logos } from '../providers/model'
import { accountEdit, editFields, replacesLogin } from './account-edit'
import { cloudDrive } from './cloud-drives'
import { createConnectionField, labelStyle, type ConnectionField } from './connection-dialog-field'
import { ConnectionDialogShell } from './connection-dialog-shell'
import { inputStyle } from './connection-fields'
import { ProviderName } from './connection-provider-name'
import { AdvancedFields, SourceFields } from './connection-source-fields'
import { ConnectionTestButton, ConnectionTestStatus, useConnectionTest } from './connection-test'
import { useDuplicateSourceDialog } from './duplicate-source-dialog'
import { ProviderSetup } from './provider-setup'
import { accountBrand, confirmSource } from './storage-source'
import { useStorageConnection } from './use-storage-connection'

const helpStyle =
  'text-[14.5px] leading-[22px] font-semibold text-[#526781] dark:text-muted-foreground'
const loginNames = ['access_key_id', 'secret_access_key', 'username', 'password']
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
  const duplicate = useDuplicateSourceDialog()
  const oauth = provider.auth_type === 'oauth2'
  const saving = update.isPending || rotate.isPending
  const [savedOpener] = useState(() => opener ?? document.activeElement)
  const cloud = cloudDrive(accountBrand(record, provider.slug, provider.protocol))
  const s3 = provider.protocol === 's3_compatible'
  const smb = provider.protocol === 'smb'
  const local = provider.protocol === 'local'
  const { testConnection, testing } = useStorageConnection()
  const test = useConnectionTest(testConnection)
  const [visible, setVisible] = useState(false)
  const [error, setError] = useState('')
  // A background refetch must not move the baseline while the form is open.
  const [initial] = useState(() => editFields(record))
  const form = useAppForm({
    defaultValues: { ...initial, status: record.status as UpdateStorageAccountDto['status'] },
    onSubmit: async ({ value }) => {
      if (saving || testing) return
      const source = accountEdit(provider.protocol, initial, value, record.settings)
      if (!source) return invalidEndpoint()
      try {
        const { credentials, ...fields } = UpdateStorageAccountSchema.parse({
          display_name: value.display_name.trim(),
          status: value.status,
          ...source,
        })
        const edit = { accountId: record.id, ...fields }
        if (
          !(await confirmSource(
            (confirm_duplicate) =>
              credentials
                ? rotate.mutateAsync({ ...edit, credentials, confirm_duplicate })
                : update.mutateAsync({ ...edit, confirm_duplicate }),
            duplicate.ask
          ))
        )
          return
        toast.success('Storage account updated')
        onOpenChange(false)
      } catch (error) {
        if (error instanceof z.ZodError) toast.error(error.issues[0].message)
        else toastAxiosError(error)
      }
    },
  })
  function invalidEndpoint() {
    setError('Enter the S3 service host without a bucket, path or credentials.')
    document.getElementById('connect-endpoint')?.focus()
  }
  async function onTest() {
    const value = form.state.values
    const blank = (['access_key_id', 'secret_access_key'] as const).find((name) => !value[name])
    if (blank) {
      test.fail('Enter the access key ID and secret access key to test this connection.')
      document.getElementById('connect-' + blank)?.focus()
      return
    }
    for (const name of ['endpoint', 'bucket', 'region']) {
      const el = document.getElementById('connect-' + name)
      if (el instanceof HTMLInputElement && !el.reportValidity()) return
    }
    const source = accountEdit(provider.protocol, initial, value, record.settings)
    if (!source?.credentials) return invalidEndpoint()
    const { credentials, settings = '{}' } = source
    const { brand } = JSON.parse(settings)
    await test.run(
      { workspace_id: wsId, provider_id: provider.id, credentials, settings, brand },
      'Connection successful. Update will save these settings.'
    )
  }
  const baseField = createConnectionField({
    Field: form.Field,
    visible,
    setVisible,
    error,
    clearError: () => setError(''),
    clearTestResult: test.clear,
  })
  // A blank login keeps the saved one. Starting to replace it makes every part required.
  const editField =
    (replacing: boolean): ConnectionField =>
    (name, label, Icon, placeholder, optional) =>
      baseField(
        name,
        label,
        Icon,
        !replacing && loginNames.includes(name) ? 'Leave blank to keep' : placeholder,
        optional || (!initial[name] && !replacing)
      )

  return (
    <ConnectionDialogShell
      onSubmit={(e) => {
        e.preventDefault()
        form.handleSubmit()
      }}
      open={open}
      onOpenChange={(next) => {
        if (!next && saving) return
        if (!next) test.cancel()
        onOpenChange(next)
      }}
      opener={savedOpener}
      blockOutsideClick
      wide={s3 || smb}
      oauth={oauth}
      busy={saving}
      title="Edit storage account"
      description={
        oauth
          ? "Update this storage account's name and status."
          : "Update this storage account's name, status and connection."
      }
      status={<ConnectionTestStatus result={test.result} />}
      footer={
        <>
          {s3 && (
            <ConnectionTestButton
              testing={testing}
              disabled={saving || testing}
              onClick={() => void onTest()}
            />
          )}
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => {
              test.cancel()
              onOpenChange(false)
            }}
            className={outlineButtonStyle}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            aria-busy={saving}
            disabled={saving || testing || authorize.isPending}
            className="h-11 rounded-full bg-[#0078D4] px-[19px] font-extrabold text-white hover:bg-[#0069BF] sm:h-[42px] sm:text-[15px] sm:px-5!"
          >
            {saving ? <BusyLabel>Updating…</BusyLabel> : 'Update'}
          </Button>
        </>
      }
    >
      <fieldset
        disabled={saving || testing}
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
        {editField(false)('display_name', 'Display name', Tag, 'Studio files')}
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
            </div>
          )}
        />
        {(s3 || smb || local) && (
          <form.Subscribe
            selector={(state) => replacesLogin(provider.protocol, initial, state.values)}
          >
            {(replacing) => {
              const field = editField(replacing)
              return (
                <>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {local && (
                      <div className="sm:col-span-2">
                        {field('external_account_id', 'Relative subfolder', Hash, 'teams/design')}
                      </div>
                    )}
                    <SourceFields field={field} s3={s3} smb={smb} drive={cloud} />
                  </div>
                  {!local && (
                    <AdvancedFields
                      field={field}
                      Field={form.Field}
                      smb={smb}
                      brand={s3 && !cloud}
                      onBrand={test.clear}
                    />
                  )}
                </>
              )
            }}
          </form.Subscribe>
        )}
        {(s3 || smb) && (
          <div className="flex items-start gap-3 rounded-[11px] bg-[#F0F6FF] p-3 text-[14.5px] font-semibold leading-[22px] text-[#365673] dark:bg-primary/10 dark:text-primary">
            <Info className="mt-0.5 size-[17px] shrink-0 text-[#0078D4] dark:text-primary" />
            {s3
              ? 'Saved keys are never shown. Leave both blank to keep them. A new endpoint needs both keys again.'
              : 'The saved username and password are never shown. Leave both blank to keep them. A new server, port or domain needs both again.'}
          </div>
        )}
        {(local || (oauth && !provider.oauth?.configured)) && <ProviderSetup provider={provider} />}
        {oauth && (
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
        )}
      </fieldset>
      {duplicate.dialog}
    </ConnectionDialogShell>
  )
}
