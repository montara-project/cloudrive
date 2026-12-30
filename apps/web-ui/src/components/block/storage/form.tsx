import { SimpleAlertScrollableDialogForm } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import z from 'zod'

import type { UpdateStorageAccountDto } from '@/lib/api/dtos/storage-account/schema'
import type { Models } from '@/lib/api/models'

import { UpdateStorageAccountSchema } from '@/lib/api/dtos/storage-account/schema'
import { queries } from '@/lib/api/queries'

import { ProviderSetup } from './provider-setup'
import { brandFor, confirmSource, sourceLabel } from './storage-source'

type EditStorageAccountFormProps = {
  wsId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  provider: Models.Provider
  record: Models.StorageAccount
}

export function EditStorageAccountForm({
  wsId,
  open,
  onOpenChange,
  record,
  provider,
}: EditStorageAccountFormProps) {
  const update = useMutation(queries.storageAccounts.update(wsId))
  const rotate = useMutation(queries.storageAccounts.rotate(wsId))
  const authorize = useMutation(queries.storageAccounts.authorizeOAuth())
  const oauth = provider.auth_type === 'oauth2'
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
    <SimpleAlertScrollableDialogForm
      onSubmit={(e) => {
        e.preventDefault()
        form.handleSubmit()
      }}
      open={open}
      onOpenChange={onOpenChange}
      title="Edit storage account"
      confirmText="Update"
      loading={update.isPending || rotate.isPending || authorize.isPending}
      size="xl"
    >
      <form.AppField
        name="display_name"
        children={(field) => <field.TextField label="Display name" asterisk />}
      />

      <form.AppField
        name="status"
        children={(field) => (
          <field.SelectField
            label="Status"
            options={[
              { label: 'Active', value: 'active' },
              { label: 'Pending auth', value: 'pending_auth' },
              { label: 'Expired', value: 'expired' },
              { label: 'Revoked', value: 'revoked' },
              { label: 'Error', value: 'error' },
            ]}
          />
        )}
      />
      {record.source && (
        <p className="text-sm [overflow-wrap:anywhere]">
          {sourceLabel(record.source, record.settings?.brand)}
        </p>
      )}
      <ProviderSetup provider={provider} brand={brand} onBrand={setBrand} />
      <form.AppField
        name="settings"
        children={(field) => <field.TextareaField label="Settings (JSON)" rows={4} />}
      />
      <p className="text-sm text-muted-foreground">
        Settings are visible to workspace members. Never paste secrets here. Leave blank to keep
        current settings or enter <code>{'{}'}</code> to clear them.
        {provider.protocol === 's3_compatible' &&
          ' Bucket and region here override credentials. To change the endpoint, replace the complete credentials below.'}
        {provider.protocol === 'local' && ' To change the subfolder, replace credentials below.'}
      </p>
      {oauth ? (
        <>
          <p className="text-sm">Save edits first. Choose the same account when reconnecting.</p>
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
          >
            {authorize.isPending ? <BusyLabel>Connecting…</BusyLabel> : 'Reconnect'}
          </Button>
        </>
      ) : (
        <>
          <form.AppField
            name="credentials"
            children={(field) => (
              <field.TextareaField
                label="Replace credentials (JSON)"
                rows={4}
                placeholder={credentialExamples[provider.protocol]}
              />
            )}
          />
          <p className="text-sm text-muted-foreground">
            Stored credentials are never shown. Leave blank to keep them unchanged. To replace them,
            enter the complete JSON object, including all required secrets.
          </p>
        </>
      )}
    </SimpleAlertScrollableDialogForm>
  )
}

const credentialExamples: Record<string, string> = {
  local: '{"subfolder":"team-documents"}',
  smb: '{"host":"server","share":"media","username":"user","password":"…"}',
  s3_compatible:
    '{"endpoint":"s3.example.org","access_key_id":"…","secret_access_key":"…","bucket":"my-bucket"}',
}
