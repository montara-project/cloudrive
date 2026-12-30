import type { ProviderPreset } from '@/lib/api/dtos/provider-presets'
import type { Models } from '@/lib/api/models'

export type CloudDrive = {
  kind: Exclude<ProviderPreset['kind'], 's3' | 'b2'>
  name: string
  website: string
  method: string
  transports: string[]
  remote?: string
  note: string
}

export const cloudDrives: CloudDrive[] = [
  {
    kind: 'proton_drive',
    name: 'Proton Drive',
    website: 'https://proton.me/drive',
    transports: ['s3_compatible'],
    method: 'rclone S3 gateway',
    remote: 'protondrive',
    note: 'The Proton Drive backend is in beta. Verify access with a test folder first.',
  },
  {
    kind: 'pcloud',
    name: 'pCloud',
    website: 'https://www.pcloud.com/',
    transports: ['s3_compatible'],
    method: 'rclone S3 gateway',
    remote: 'pcloud',
    note: 'Authorize pCloud in rclone and choose the data region for your account.',
  },
  {
    kind: 'cloudgate',
    name: 'CloudGate',
    website: 'https://www.cloudgate-app.com/',
    transports: ['smb', 'local'],
    method: 'Externally synced folder',
    note: 'Cloudrive cannot sign in to CloudGate. A downloaded copy stays local unless you arrange a separate sync.',
  },
  {
    kind: 'mega',
    name: 'MEGA',
    website: 'https://mega.io/',
    transports: ['s3_compatible'],
    method: 'rclone or MEGA S4',
    remote: 'mega',
    note: 'For a MEGA S4 bucket, use its endpoint, region and S4 keys directly. For MEGA Cloud Drive, use rclone.',
  },
  {
    kind: 'terabox',
    name: 'TeraBox',
    website: 'https://www.terabox.com/',
    transports: ['smb', 'local'],
    method: 'Externally synced folder',
    note: 'Direct TeraBox sign-in is unavailable. Sync or export your files to a folder separately before sharing it.',
  },
]

export function cloudDrive(kind: unknown) {
  return cloudDrives.find((drive) => drive.kind === kind)
}

export function cloudOptions(providers: Models.Provider[], presets: ProviderPreset[]) {
  return cloudDrives.flatMap((drive) => {
    if (!presets.some((p) => p.kind === drive.kind)) return []
    return drive.transports.flatMap((slug) => {
      const provider = providers.find(
        (p) => p.slug === slug && p.protocol === slug && p.is_active && !p.connect_restricted
      )
      return provider ? [{ id: drive.kind + ':' + provider.id, provider, drive }] : []
    })
  })
}
