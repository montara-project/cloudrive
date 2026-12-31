import { useAppForm } from '@cloudrive/shared/hooks'
import { cn } from '@cloudrive/shared/lib'
import { Button, BusyLabel } from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Hash, Plug, Info, Tag } from 'lucide-react'
import { useState, type ReactElement } from 'react'

import type { ProviderPreset } from '@/lib/api/dtos/provider-presets'

import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { CloudDriveSetup } from './cloud-drive-setup'
import { cloudDrive, cloudOptions } from './cloud-drives'
import { createConnectionField, labelStyle, required } from './connection-dialog-field'
import { ConnectionDialogShell } from './connection-dialog-shell'
import { connectionConfig, connectionFields } from './connection-fields'
import { ProviderSelect } from './connection-provider-select'
import { connectionProviders } from './connection-providers'
import { AdvancedFields, SourceFields } from './connection-source-fields'
import { ConnectionTestButton, ConnectionTestStatus, useConnectionTest } from './connection-test'
import { ProviderSetup } from './provider-setup'
import { useStorageConnection } from './use-storage-connection'

export function ConnectionDialog({
  wsId,
  children,
  initialProviderId = '',
  preset,
  onDismiss,
}: {
  wsId: string
  children?: ReactElement
  initialProviderId?: string
  preset?: ProviderPreset
  onDismiss?: () => void
}) {
  const [opener] = useState(() => (children ? null : document.activeElement))
  const [open, setOpen] = useState(!children)
  const { workspace } = useWorkspaceContext()
  const { available, providers, busy, connect, testConnection, testing, duplicateDialog } =
    useStorageConnection()
  const presets = useQuery({ ...queries.providers.presets(wsId), enabled: open && !!wsId })
  const initialId =
    preset && cloudDrive(preset.kind) ? preset.kind + ':' + initialProviderId : initialProviderId
  const [id, setId] = useState(initialId)
  const options = cloudOptions(
    available,
    preset ? [preset, ...(presets.data ?? [])] : (presets.data ?? [])
  )
  const selected = options.find((option) => option.id === id)
  const drive = selected?.drive
  const provider = id
    ? (selected?.provider ?? available.find((p) => p.id === id))
    : (available.find((p) => p.slug === 'google_drive') ?? available[0])
  const info = provider && connectionProviders.get(provider.slug)
  const oauth = provider?.auth_type === 'oauth2'
  const s3 = provider?.protocol === 's3_compatible'
  const smb = provider?.protocol === 'smb'
  const local = provider?.protocol === 'local'
  const [visible, setVisible] = useState(false)
  const [error, setError] = useState('')
  const test = useConnectionTest(testConnection)
  function defaults(key: string) {
    const initial = key === initialId ? preset : undefined
    const cloud = options.find((option) => option.id === key)?.drive
    return {
      ...connectionFields,
      display_name: cloud?.name ?? '',
      endpoint: initial?.endpoint ?? '',
      region: initial?.region ?? (cloud?.remote ? 'us-east-1' : ''),
      brand: initial?.kind === 'b2' ? 'b2' : 'auto',
    }
  }
  const form = useAppForm({
    defaultValues: defaults(id),
    onSubmit: async ({ value }) => {
      if (!provider || busy || testing || (!s3 && !smb && !oauth && !local)) return
      const config = connectionConfig(provider.protocol, value, drive?.kind)
      if (!config) {
        setError('Enter the S3 service host without a bucket, path or credentials.')
        document.getElementById('connect-endpoint')?.focus()
        return
      }
      setError('')
      const { brand, ...source } = config
      if (
        await connect(
          {
            workspace_id: wsId,
            provider_id: provider.id,
            display_name: value.display_name.trim(),
            external_account_id: value.external_account_id.trim(),
            account_email: value.account_email.trim(),
            ...source,
          },
          brand
        )
      )
        close()
    },
  })
  async function onTest() {
    if (!provider || busy || testing || !s3) return
    // Browser validation on the S3 fields only; account labels are not
    // part of a test and must not block it.
    for (const name of ['endpoint', 'bucket', 'region', 'access_key_id', 'secret_access_key']) {
      const el = document.getElementById('connect-' + name)
      if (el instanceof HTMLInputElement && !el.reportValidity()) return
    }
    const value = form.state.values
    const config = connectionConfig(provider.protocol, value, drive?.kind)
    if (!config) {
      setError('Enter the S3 service host without a bucket, path or credentials.')
      document.getElementById('connect-endpoint')?.focus()
      return
    }
    setError('')
    await test.run(
      { workspace_id: wsId, provider_id: provider.id, ...config },
      'Connection successful. Connect account will save these settings.'
    )
  }
  function changeProvider(next: string) {
    form.reset(defaults(next))
    setVisible(false)
    setError('')
    test.clear()
    setId(next)
  }
  function close() {
    test.cancel()
    setOpen(false)
    changeProvider(initialId)
    onDismiss?.()
  }
  const field = createConnectionField({
    Field: form.Field,
    visible,
    setVisible,
    error,
    clearError: () => setError(''),
    clearTestResult: test.clear,
  })

  return (
    <ConnectionDialogShell
      open={open}
      onOpenChange={(next) => {
        if (next) setOpen(true)
        else if (!busy) close()
      }}
      trigger={children}
      opener={opener}
      wide={s3 || smb}
      oauth={oauth}
      busy={busy}
      title="Connect storage account"
      description={
        <>
          Add a storage account to{' '}
          {workspace?.name ? 'the ' + workspace.name + ' workspace' : 'this workspace'}.
        </>
      }
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
      status={<ConnectionTestStatus result={test.result} />}
      footer={
        <>
          {s3 && (
            <ConnectionTestButton
              testing={testing}
              disabled={busy || testing || !provider}
              onClick={() => void onTest()}
            />
          )}
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={close}
            className="h-11 rounded-full border-border px-[18px] font-bold shadow-none sm:h-[42px] sm:text-[14.5px]"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={busy || testing || !provider || (oauth && !provider.oauth?.configured)}
            className="h-11 rounded-full bg-[#0078D4] px-[19px] font-extrabold text-white hover:bg-[#0069BF] sm:h-[42px] sm:text-[15px] sm:px-5!"
          >
            {busy ? (
              <BusyLabel>Connecting…</BusyLabel>
            ) : oauth ? (
              <>
                <ArrowUpRight />
                Continue with {provider?.slug === 'google_drive' ? info?.name : info?.signIn}
              </>
            ) : (
              <>
                <Plug />
                {drive && !drive.remote ? 'Link folder' : 'Connect account'}
              </>
            )}
          </Button>
        </>
      }
    >
      <fieldset
        disabled={busy || testing}
        className={cn('flex min-w-0 flex-col', oauth ? 'mt-[19px] gap-[19px]' : 'mt-4 gap-4')}
      >
        <div className="flex flex-col gap-2">
          <label htmlFor="connect-provider" className={labelStyle}>
            Provider {required}
          </label>
          <ProviderSelect
            provider={provider}
            selected={selected}
            title={id === initialId ? preset?.name : undefined}
            options={options}
            available={available}
            providers={providers}
            busy={busy || testing}
            onChange={changeProvider}
          />
        </div>
        {drive && <CloudDriveSetup key={'setup:' + id} drive={drive} local={local} />}
        {(s3 || smb || local) && (
          <div key={id || provider?.id} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {field('display_name', 'Display name', Tag, s3 ? 'Archive storage' : 'Studio files')}
            {field(
              'external_account_id',
              local ? 'Relative subfolder' : 'External account ID',
              Hash,
              s3 ? 'team-archive' : local ? 'teams/design' : 'nas-studio'
            )}
            <SourceFields field={field} s3={s3} smb={smb} drive={drive} />
          </div>
        )}
        {(s3 || smb) && (
          <AdvancedFields
            key={provider?.slug}
            field={field}
            Field={form.Field}
            smb={smb}
            brand={s3 && !drive}
            accountEmail
            onBrand={test.clear}
          />
        )}
        {provider && (local || (oauth && !provider.oauth?.configured)) ? (
          <ProviderSetup provider={provider} />
        ) : (
          provider && (
            <div
              className={cn(
                'flex items-start gap-3 rounded-[11px] bg-[#F0F6FF] text-[14.5px] font-semibold leading-[22px] text-[#365673] dark:bg-primary/10 dark:text-primary',
                oauth ? 'px-4 py-[15px]' : 'p-3'
              )}
            >
              <Info className="mt-0.5 size-[17px] shrink-0 text-[#0078D4] dark:text-primary" />
              {oauth
                ? provider.slug === 'google_drive'
                  ? 'You’ll sign in with Google and review the permissions Cloudrive needs to access your Drive files.'
                  : 'Sign in with ' +
                    info?.signIn +
                    ' to review the access Cloudrive needs. Your files stay in ' +
                    provider.name +
                    '.'
                : s3
                  ? 'Cloudrive encrypts your access keys before storing them.'
                  : 'Cloudrive encrypts your password before storing it.'}
            </div>
          )
        )}
      </fieldset>
      {duplicateDialog}
    </ConnectionDialogShell>
  )
}
