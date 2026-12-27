import { SimpleAlertScrollableDialogForm } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { useSelector } from '@tanstack/react-form'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import z from 'zod'

import type { UpdateStorageAccountDto } from '@/lib/api/dtos/storage-account/schema'
import type { Models } from '@/lib/api/models'

import {
  ConnectStorageAccountSchema,
  normalizePCloudCredentials,
  UpdateStorageAccountSchema,
} from '@/lib/api/dtos/storage-account/schema'
import { queries } from '@/lib/api/queries'

import { providerGuide } from './provider-guides'
import { ProviderSetup } from './provider-setup'
import { brandFor, sourceLabel, template, changeBrand, confirmSource } from './storage-source'

type ConnectFormValues = z.input<typeof ConnectStorageAccountSchema> & {
  pcHost: string
  pcMode: string
  pcEmail: string
  pcSecret: string
}

type ConnectStorageAccountFormProps = {
  wsId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ConnectStorageAccountForm({
  wsId,
  open,
  onOpenChange,
}: ConnectStorageAccountFormProps) {
  const [brand, setBrand] = useState('other')
  const providers = useQuery(queries.providers.list())
  const mutation = useMutation(queries.storageAccounts.connect())
  const authorize = useMutation(queries.storageAccounts.authorizeOAuth())

  const available = (providers.data?.data ?? []).filter(
    (p) => p.is_active && !p.connect_restricted && providerGuide(p.slug)
  )

  const defaultValues: ConnectFormValues = {
    workspace_id: wsId,
    provider_id: '',
    pcHost: 'eapi.pcloud.com',
    pcMode: 'auth',
    pcEmail: '',
    pcSecret: '',
    display_name: '',
    account_email: '',
    external_account_id: '',
    credentials: '',
    settings: '',
  }

  const form = useAppForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      try {
        const provider = available.find((p) => p.id === value.provider_id)
        if (!provider || (provider.auth_type === 'oauth2' && !provider.oauth?.configured)) return

        // Validation is conditional: OAuth providers never fill the
        // credentials form, so the full schema (which requires it) cannot
        // run for them — only the workspace + provider pair is needed.
        if (provider.auth_type === 'oauth2') {
          const dto = ConnectStorageAccountSchema.pick({
            workspace_id: true,
            provider_id: true,
          }).parse(value)

          // The server-hosted authorization-code flow mints and seals the
          // credentials. The browser leaves for the consent screen; the
          // server callback returns to /storage.
          await authorize.mutateAsync({ providerSlug: provider.slug, wsId: dto.workspace_id })
          onOpenChange(false)
          return
        }

        if (provider.protocol === 'local') {
          value = {
            ...value,
            credentials: JSON.stringify({ subfolder: value.external_account_id }),
            account_email: '',
            settings: '',
          }
        } else if (provider.slug === 'pcloud') {
          const { pcHost: host, pcMode, pcSecret, pcEmail } = value
          value = {
            ...value,
            credentials: JSON.stringify(
              pcMode === 'auth'
                ? { host, auth: pcSecret }
                : normalizePCloudCredentials({ host, email: pcEmail, password: pcSecret })
            ),
          }
        }
        const dto = ConnectStorageAccountSchema.parse(
          provider.slug === 'mega'
            ? {
                ...value,
                external_account_id: value.account_email?.trim().toLowerCase(),
                account_email: value.account_email?.trim(),
                credentials: JSON.stringify({
                  email: value.account_email?.trim(),
                  password: value.credentials,
                }),
                settings: '',
              }
            : value
        )
        if (
          !(await confirmSource((confirm_duplicate) =>
            mutation.mutateAsync({
              confirm_duplicate,
              workspace_id: dto.workspace_id,
              provider_id: dto.provider_id,
              display_name: dto.display_name,
              external_account_id: dto.external_account_id,
              credentials: dto.credentials,
              ...(dto.account_email ? { account_email: dto.account_email } : {}),
              ...(provider.protocol === 's3_compatible'
                ? { settings: { ...dto.settings, brand } }
                : dto.settings
                  ? { settings: dto.settings }
                  : {}),
            })
          ))
        )
          return
        form.reset()
        onOpenChange(false)
      } catch (error) {
        if (error instanceof z.ZodError) toast.error(error.issues[0].message)
        else toastAxiosError(error)
      }
    },
  })

  const selectedProviderId = useSelector(form.store, (state) => state.values.provider_id)
  const selectedProvider = available.find((p) => p.id === selectedProviderId)
  const isOAuthProvider = selectedProvider?.auth_type === 'oauth2'

  // Credential shapes differ per provider, so the placeholders show the
  // selected provider's real shape instead of the S3 one.
  const isLocal = selectedProvider?.protocol === 'local'
  const isMega = selectedProvider?.slug === 'mega'
  const isPCloud = selectedProvider?.slug === 'pcloud'
  const pcLogin = useSelector(form.store, (state) => state.values.pcMode === 'login')
  const pcReady = useSelector(
    form.store,
    (state) => !!state.values.pcSecret && (!pcLogin || !!state.values.pcEmail.trim())
  )
  const isSMBProvider = selectedProvider?.slug === 'smb'
  const credentialsPlaceholder = isSMBProvider
    ? '{"host": "192.168.1.10", "share": "media", "username": "user", "password": "…"}'
    : '{"endpoint": "s3.example.org", "bucket": "my-bucket", "access_key_id": "…", "secret_access_key": "…"}'
  const settingsPlaceholder = isSMBProvider
    ? '{"root_prefix": "music"}'
    : '{"region": "your-region"}'

  return (
    <SimpleAlertScrollableDialogForm
      onSubmit={(e) => {
        e.preventDefault()
        form.handleSubmit()
      }}
      open={open}
      onOpenChange={(open) => {
        if (!open) form.reset()
        onOpenChange(open)
      }}
      title="Connect storage account"
      description="Link a cloud storage provider account to this workspace."
      confirmText={
        isOAuthProvider ? `Continue with ${selectedProvider?.name ?? 'provider'}` : 'Connect'
      }
      loading={mutation.isPending || authorize.isPending}
      disabled={
        !selectedProvider ||
        (isPCloud && !pcReady) ||
        (isOAuthProvider && !selectedProvider.oauth?.configured)
      }
      size="xl"
    >
      <form.AppField
        name="provider_id"
        children={(field) => (
          <field.SelectField
            label="Provider"
            placeholder="Select provider"
            options={available.map((p) => ({
              label: ['mega', 'pcloud'].includes(p.slug) ? p.name + ' (Beta)' : p.name,
              value: p.id,
            }))}
            loading={providers.isLoading}
            onSelect={(id) => {
              form.resetField('external_account_id')
              form.resetField('pcSecret')
              form.resetField('account_email')
              form.resetField('pcEmail')
              form.resetField('pcMode')
              form.resetField('pcHost')
              setBrand('other')
              const initial = template(available.find((p) => p.id === id)?.protocol)
              form.setFieldValue('credentials', initial.credentials)
              form.setFieldValue('settings', initial.settings)
            }}
            asterisk
          />
        )}
      />

      {selectedProvider && (
        <ProviderSetup
          key={selectedProvider.id}
          provider={selectedProvider}
          brand={brand}
          onBrand={(next) => {
            const fields = changeBrand(form.state.values, brand, next)
            form.setFieldValue('credentials', fields.credentials)
            form.setFieldValue('settings', fields.settings)
            setBrand(next)
          }}
        />
      )}

      {selectedProvider && !isOAuthProvider && (
        <>
          <form.AppField
            name="display_name"
            children={(field) => (
              <field.TextField
                label="Display name"
                placeholder={
                  isLocal
                    ? 'Team files'
                    : isMega
                      ? 'My MEGA drive'
                      : isPCloud
                        ? 'My pCloud'
                        : isSMBProvider
                          ? 'Media share'
                          : 'Production bucket'
                }
                asterisk
              />
            )}
          />

          {isMega ? (
            <>
              <form.AppField
                name="account_email"
                children={(field) => (
                  <field.TextField label="MEGA email" type="email" required asterisk />
                )}
              />
              <form.AppField
                name="credentials"
                children={(field) => (
                  <field.PasswordField label="MEGA password" required asterisk />
                )}
              />
            </>
          ) : (
            <>
              <form.AppField
                name="external_account_id"
                children={(field) => (
                  <field.TextField
                    label={isLocal ? 'Relative subfolder' : 'External account ID'}
                    placeholder={
                      isLocal
                        ? 'teams/design'
                        : isPCloud
                          ? 'personal-eu'
                          : isSMBProvider
                            ? 'nas-media'
                            : 'my-bucket'
                    }
                    asterisk
                  />
                )}
              />

              {!isLocal && (
                <>
                  {isPCloud ? (
                    <>
                      <form.AppField
                        name="pcHost"
                        children={(field) => (
                          <field.SelectField
                            label="Data region"
                            options={[
                              { label: 'Europe', value: 'eapi.pcloud.com' },
                              { label: 'United States', value: 'api.pcloud.com' },
                            ]}
                            asterisk
                          />
                        )}
                      />
                      <form.AppField
                        name="pcMode"
                        children={(field) => (
                          <field.SelectField
                            label="Authentication"
                            options={[
                              { label: 'API auth token', value: 'auth' },
                              { label: 'Email and password', value: 'login' },
                            ]}
                            onSelect={() => form.resetField('pcSecret')}
                            asterisk
                          />
                        )}
                      />
                      {pcLogin && (
                        <form.AppField
                          name="pcEmail"
                          children={(field) => <field.TextField label="pCloud email" asterisk />}
                        />
                      )}
                      <form.AppField
                        name="pcSecret"
                        children={(field) => (
                          <field.PasswordField
                            label={pcLogin ? 'pCloud password' : 'API auth token'}
                            asterisk
                          />
                        )}
                      />
                    </>
                  ) : (
                    <>
                      <form.AppField
                        name="account_email"
                        children={(field) => (
                          <field.TextField label="Account email" placeholder="Optional" />
                        )}
                      />

                      <form.AppField
                        name="credentials"
                        children={(field) => (
                          <field.TextareaField
                            label="Credentials (JSON)"
                            placeholder={credentialsPlaceholder}
                            note="Stored encrypted. Replace all REPLACE_ values and fill in the required keys."
                            rows={7}
                            asterisk
                          />
                        )}
                      />
                    </>
                  )}
                  <form.AppField
                    name="settings"
                    children={(field) => (
                      <field.TextareaField
                        label="Settings (JSON, optional)"
                        placeholder={
                          isPCloud ? '{"root_prefix": "Documents"}' : settingsPlaceholder
                        }
                        rows={3}
                      />
                    )}
                  />
                </>
              )}
            </>
          )}
        </>
      )}
    </SimpleAlertScrollableDialogForm>
  )
}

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
                  credentials:
                    provider.protocol === 'pcloud'
                      ? normalizePCloudCredentials(credentials)
                      : credentials,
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
            Reconnect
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
  mega: '{"email":"user@example.org","password":"…"}',
  pcloud: '{"host":"eapi.pcloud.com","email":"user@example.org","password":"…"}',
  smb: '{"host":"server","share":"media","username":"user","password":"…"}',
  s3_compatible:
    '{"endpoint":"s3.example.org","access_key_id":"…","secret_access_key":"…","bucket":"my-bucket"}',
}
