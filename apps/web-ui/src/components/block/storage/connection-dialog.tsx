import { useAppForm } from '@cloudrive/shared/hooks'
import { cn } from '@cloudrive/shared/lib'
import {
  Button,
  BusyLabel,
  Dialog,
  DialogTrigger,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogDescription,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowUpRight,
  ChevronRight,
  Database,
  Eye,
  EyeOff,
  Folder,
  Globe,
  Hash,
  KeyRound,
  LockKeyhole,
  Mail,
  MapPin,
  Network,
  Plug,
  Server,
  Info,
  Tag,
  UserRound,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useState, type ReactElement } from 'react'

import type { ProviderPreset } from '@/lib/api/dtos/provider-presets'

import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { CloudDriveSetup } from './cloud-drive-setup'
import { cloudDrive, cloudOptions } from './cloud-drives'
import { connectionConfig, connectionFields, inputStyle, s3Endpoint } from './connection-fields'
import { ProviderSelect } from './connection-provider-select'
import { connectionProviders } from './connection-providers'
import { ProviderSetup } from './provider-setup'
import { s3Guides } from './s3-guides'
import { useStorageConnection } from './use-storage-connection'

const labelStyle = 'text-[14.5px] font-extrabold leading-5'
const required = (
  <span className="text-[#B72D3C] dark:text-red-400" aria-hidden>
    *
  </span>
)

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
  const { available, providers, busy, connect } = useStorageConnection()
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
      if (!provider || busy || (!s3 && !smb && !oauth && !local)) return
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
  function changeProvider(next: string) {
    form.reset(defaults(next))
    setVisible(false)
    setError('')
    setId(next)
  }
  function close() {
    setOpen(false)
    changeProvider(initialId)
    onDismiss?.()
  }
  function field(
    name: keyof typeof connectionFields,
    label: string,
    Icon: LucideIcon,
    placeholder: string,
    optional = false
  ) {
    const secret = name === 'password' || name === 'secret_access_key'
    const type =
      secret && !visible
        ? 'password'
        : name === 'account_email'
          ? 'email'
          : name === 'port'
            ? 'number'
            : 'text'
    return (
      <form.Field name={name} key={name}>
        {(input) => (
          <div className="flex min-w-0 flex-col gap-1.5">
            <label className={labelStyle} htmlFor={'connect-' + name}>
              {label} {!optional && required}
            </label>
            <div className="relative flex items-center">
              <Icon
                className="pointer-events-none absolute left-[13px] size-[17px] text-[#526781] dark:text-muted-foreground"
                aria-hidden
              />
              <Input
                id={'connect-' + name}
                name={name}
                type={type}
                value={input.state.value}
                placeholder={placeholder}
                required={!optional}
                autoComplete={secret ? 'new-password' : 'off'}
                min={name === 'port' ? 1 : undefined}
                max={name === 'port' ? 65535 : undefined}
                title={
                  name === 'share'
                    ? 'Enter the share name only. Set a subfolder under Advanced settings.'
                    : name === 'host'
                      ? 'Enter a server name or IP address without a path.'
                      : undefined
                }
                onInvalid={(event) => {
                  const section = event.currentTarget.closest('details')
                  if (section) section.open = true
                }}
                aria-invalid={name === 'endpoint' && error ? true : undefined}
                pattern={
                  name === 'share' || name === 'host'
                    ? '(?=.*\\S)[^\\x2f\\x5c]+'
                    : !optional && !secret
                      ? '.*\\S.*'
                      : undefined
                }
                onChange={(e) => {
                  input.handleChange(e.target.value)
                  if (name === 'endpoint') setError('')
                }}
                onBlur={input.handleBlur}
                className={cn(inputStyle, 'pl-10', secret && 'pr-11')}
              />
              {secret && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
                  className="absolute right-0 size-11 text-[#526781] dark:text-muted-foreground"
                  onClick={() => setVisible(!visible)}
                >
                  {visible ? <EyeOff /> : <Eye />}
                </Button>
              )}
            </div>
            {name === 'endpoint' && error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {name === 'endpoint' && s3Endpoint(input.state.value)?.secure === false && (
              <p className="text-sm text-amber-800 dark:text-amber-300">
                HTTP does not encrypt traffic to this endpoint.
              </p>
            )}
          </div>
        )}
      </form.Field>
    )
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setOpen(true)
        else if (!busy) close()
      }}
    >
      {children && <DialogTrigger asChild>{children}</DialogTrigger>}
      <DialogPortal>
        <DialogOverlay className="bg-[#0D203C63] backdrop-filter-none!" />
      </DialogPortal>
      <DialogContent
        onCloseAutoFocus={(e) => {
          if (opener instanceof HTMLElement) {
            e.preventDefault()
            opener.focus()
          }
        }}
        overlay={false}
        showCloseButton={false}
        className={cn(
          'max-h-[calc(100dvh-24px)] w-[calc(100%-24px)] overflow-hidden rounded-[20px] border-0 p-0 font-nunito text-[#14243D] shadow-[0_20px_60px_#0D203C33] sm:rounded-[20px] dark:text-foreground',
          s3 || smb ? 'max-w-[644px]' : 'max-w-[588px]'
        )}
      >
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(e) => {
            e.preventDefault()
            void form.handleSubmit()
          }}
        >
          <div
            className={cn(
              'min-h-0 overflow-y-auto px-4 pt-5 sm:px-7 sm:pt-6',
              oauth ? 'pb-[26px]' : 'pb-[23px]'
            )}
          >
            <div className="flex items-center justify-between gap-3">
              <DialogTitle className="text-[22px] leading-[34px] font-black sm:text-2xl sm:leading-[34px]">
                Connect storage account
              </DialogTitle>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close"
                disabled={busy}
                onClick={close}
                className="size-11 shrink-0 text-[#526781] sm:size-[34px] dark:text-muted-foreground"
              >
                <X className="size-5!" />
              </Button>
            </div>
            <DialogDescription className="mt-3 text-[15px] leading-[21px] font-semibold text-[#526781] dark:text-muted-foreground">
              Add a storage account to{' '}
              {workspace?.name ? 'the ' + workspace.name + ' workspace' : 'this workspace'}.
            </DialogDescription>
            <fieldset
              disabled={busy}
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
                  busy={busy}
                  onChange={changeProvider}
                />
              </div>
              {drive && <CloudDriveSetup key={'setup:' + id} drive={drive} local={local} />}
              {(s3 || smb || local) && (
                <div key={id || provider?.id} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {field(
                    'display_name',
                    'Display name',
                    Tag,
                    s3 ? 'Archive storage' : 'Studio files'
                  )}
                  {field(
                    'external_account_id',
                    local ? 'Relative subfolder' : 'External account ID',
                    Hash,
                    s3 ? 'team-archive' : local ? 'teams/design' : 'nas-studio'
                  )}
                  {s3 && (
                    <>
                      <div className="sm:col-span-2">
                        {field(
                          'endpoint',
                          'Endpoint',
                          Globe,
                          drive
                            ? 'https://gateway.example.com'
                            : 'https://s3.us-east-1.amazonaws.com'
                        )}
                      </div>
                      {field(
                        'bucket',
                        'Bucket name',
                        Database,
                        drive ? 'cloudrive' : 'team-archive'
                      )}
                      {field('region', 'Region', MapPin, 'us-east-1')}
                      <div className="sm:col-span-2">
                        {field('access_key_id', 'Access key ID', KeyRound, 'Enter access key ID')}
                      </div>
                      <div className="sm:col-span-2">
                        {field(
                          'secret_access_key',
                          'Secret access key',
                          LockKeyhole,
                          'Enter secret access key'
                        )}
                      </div>
                    </>
                  )}
                  {smb && (
                    <>
                      {field('host', 'Server', Server, 'nas.office.local')}
                      {field('share', 'Share name', Folder, 'Studio')}
                      {field(
                        'username',
                        drive ? 'SMB username' : 'Username',
                        UserRound,
                        'Username'
                      )}
                      {field(
                        'password',
                        drive ? 'SMB password' : 'Password',
                        LockKeyhole,
                        'Enter password'
                      )}
                    </>
                  )}
                </div>
              )}
              {(s3 || smb) && (
                <details key={provider?.slug} className="group">
                  <summary className="flex min-h-[26px] cursor-pointer flex-wrap items-center gap-x-2 text-[14.5px] font-semibold text-[#526781] dark:text-muted-foreground max-sm:min-h-11">
                    <ChevronRight className="size-4 text-[#0078D4] group-open:rotate-90" />
                    <strong className="font-extrabold text-[#006ABF] dark:text-primary">
                      Advanced settings
                    </strong>
                    <span>Account email, {s3 && !drive ? 'custom settings' : 'root folder'}</span>
                  </summary>
                  <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {field('account_email', 'Account email', Mail, 'Optional', true)}
                    {field('root_prefix', 'Root folder', Folder, 'Optional', true)}
                    {smb && (
                      <>
                        {field('port', 'Port', Network, '445', true)}
                        {field('domain', 'Domain', Globe, 'Optional', true)}
                      </>
                    )}
                    {s3 && !drive && (
                      <form.Field name="brand">
                        {(input) => (
                          <div className="flex flex-col gap-1.5 sm:col-span-2">
                            <label className={labelStyle} htmlFor="connect-brand">
                              S3 service
                            </label>
                            <Select value={input.state.value} onValueChange={input.handleChange}>
                              <SelectTrigger id="connect-brand" className={inputStyle}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="auto">Detect from endpoint</SelectItem>
                                {Array.from(s3Guides, ([key, item]) => (
                                  <SelectItem key={key} value={key}>
                                    {item.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        )}
                      </form.Field>
                    )}
                  </div>
                </details>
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
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t bg-[#F8FAFD] px-4 py-4 max-sm:[&_button]:px-3 max-[380px]:[&_button]:text-[13px] sm:min-h-[82px] sm:px-7 dark:bg-card">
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
              disabled={busy || !provider || (oauth && !provider.oauth?.configured)}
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
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
