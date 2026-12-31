import type { ComponentType, ReactNode } from 'react'

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@cloudrive/shared/ui'
import {
  ChevronRight,
  Database,
  Folder,
  Globe,
  KeyRound,
  LockKeyhole,
  Mail,
  MapPin,
  Network,
  Server,
  UserRound,
} from 'lucide-react'

import type { CloudDrive } from './cloud-drives'

import { labelStyle, type ConnectionField } from './connection-dialog-field'
import { inputStyle } from './connection-fields'
import { s3Guides } from './s3-guides'

export function SourceFields({
  field,
  s3,
  smb,
  drive,
}: {
  field: ConnectionField
  s3: boolean
  smb: boolean
  drive?: CloudDrive
}) {
  return (
    <>
      {s3 && (
        <>
          <div className="sm:col-span-2">
            {field(
              'endpoint',
              'Endpoint',
              Globe,
              drive ? 'https://gateway.example.com' : 'https://s3.us-east-1.amazonaws.com'
            )}
          </div>
          {field('bucket', 'Bucket name', Database, drive ? 'cloudrive' : 'team-archive')}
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
          {field('username', drive ? 'SMB username' : 'Username', UserRound, 'Username')}
          {field('password', drive ? 'SMB password' : 'Password', LockKeyhole, 'Enter password')}
        </>
      )}
    </>
  )
}

export function AdvancedFields({
  field,
  Field,
  smb,
  brand,
  accountEmail = false,
  onBrand,
}: {
  field: ConnectionField
  Field: ComponentType<{
    name: 'brand'
    children: (input: {
      state: { value: string }
      handleChange: (value: string) => void
    }) => ReactNode
  }>
  smb: boolean
  brand: boolean
  /** The API sets the email only when the account is connected. */
  accountEmail?: boolean
  onBrand: () => void
}) {
  const summary =
    (accountEmail ? 'Account email, ' : '') + (brand ? 'custom settings' : 'root folder')
  return (
    <details className="group">
      <summary className="flex min-h-[26px] cursor-pointer flex-wrap items-center gap-x-2 text-[14.5px] font-semibold text-[#526781] dark:text-muted-foreground max-sm:min-h-11">
        <ChevronRight className="size-4 text-[#0078D4] group-open:rotate-90" />
        <strong className="font-extrabold text-[#006ABF] dark:text-primary">
          Advanced settings
        </strong>
        <span className="first-letter:uppercase">{summary}</span>
      </summary>
      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        {accountEmail && field('account_email', 'Account email', Mail, 'Optional', true)}
        {field('root_prefix', 'Root folder', Folder, 'Optional', true)}
        {smb && (
          <>
            {field('port', 'Port', Network, '445', true)}
            {field('domain', 'Domain', Globe, 'Optional', true)}
          </>
        )}
        {brand && (
          <Field name="brand">
            {(input) => (
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label className={labelStyle} htmlFor="connect-brand">
                  S3 service
                </label>
                <Select
                  value={input.state.value}
                  onValueChange={(next) => {
                    input.handleChange(next)
                    onBrand()
                  }}
                >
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
          </Field>
        )}
      </div>
    </details>
  )
}
