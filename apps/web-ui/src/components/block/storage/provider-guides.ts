import { s3Guide } from './s3-guides'

type Guide = {
  example?: { endpoint: string; region: string }
  consoleLink?: [string, string]
  steps: string[]
  troubleshooting: string
}

const guides = new Map<string, Guide>([
  [
    'google_drive',
    {
      consoleLink: ['Google Cloud Console', 'https://console.cloud.google.com/'],
      steps: [
        'Enable the Google Drive API in your project. Configure the consent screen and add your email as a test user if the app is in testing. External apps in Testing issue Drive refresh tokens that expire after 7 days.',
        'Create a Web application OAuth client. Add the redirect URL below to Authorized redirect URIs.',
        'Allow openid, email, profile and https://www.googleapis.com/auth/drive (full Drive access).',
        'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the API server.',
      ],
      troubleshooting:
        'For access denied, check the test user list. For redirect_uri_mismatch, check the scheme, port and callback path.',
    },
  ],
  [
    'onedrive',
    {
      consoleLink: ['Microsoft Entra admin center', 'https://entra.microsoft.com/'],
      steps: [
        'In App registrations, register an application for the accounts you want to support. Add the redirect URL below under Web.',
        'Add Microsoft Graph delegated permissions Files.ReadWrite.All, User.Read and offline_access.',
        'Create a client secret. Set ONEDRIVE_CLIENT_ID to the application ID and ONEDRIVE_CLIENT_SECRET to the secret value on the API server.',
        'Match ONEDRIVE_TENANT_ID to the supported accounts (common by default, consumers, organizations or a directory ID).',
      ],
      troubleshooting:
        'If sign-in fails, check the tenant and secret expiry. Use the secret value, not its ID.',
    },
  ],
  [
    'dropbox',
    {
      consoleLink: ['Dropbox App Console', 'https://www.dropbox.com/developers/apps'],
      steps: [
        'Create a scoped app. Choose App folder for isolated storage or Full Dropbox for account-wide access.',
        'Under Settings, add the redirect URL below to OAuth 2 redirect URIs.',
        'Under Permissions, enable account_info.read, files.metadata.read, files.content.read and files.content.write. Submit the changes.',
        'Set DROPBOX_CLIENT_ID to the app key and DROPBOX_CLIENT_SECRET to the app secret on the API server.',
      ],
      troubleshooting:
        'If a scope is rejected, save the app permissions and authorize again. Cloudrive requests offline access for token renewal.',
    },
  ],
  [
    'smb',
    {
      steps: [
        'On your file server or NAS, share a folder. Grant the account list, read, write and delete access to the share and its files.',
        'Enter a display name and a unique external account ID, such as nas-media.',
        'In Credentials, enter host and share as JSON. Include username, password and domain as required. The optional port is a string (default "445").',
        'To use a subfolder, set root_prefix in Settings relative to the share.',
      ],
      troubleshooting:
        'Use the share name alone without slashes. For timeouts, check that the API server can reach the SMB port. A NAS on a private network works only if the server admin allows private endpoints.',
    },
  ],
  [
    'local',
    {
      steps: [
        'Mount a dedicated volume on the API server. Set LOCAL_STORAGE_ROOT to its absolute path and restart the API. Leaving it empty disables Local.',
        'Create a separate writable subfolder for this workspace. Avoid overlapping account folders and symbolic links.',
        'As a server super user who also owns or administers the organization, enter a display name and the relative subfolder, for example teams/design.',
        'Uploads are limited to 64 MiB. Deletion is permanent. Only empty folders can be removed. Quota covers the entire filesystem.',
      ],
      troubleshooting:
        'Confirm that the subfolder exists and the API can read and write it. To change folders, rotate credentials using {"subfolder":"teams/design"}.',
    },
  ],
])

export function providerGuide(slug: string, brand = 'other'): Guide | undefined {
  if (slug === 's3_compatible') return s3Guide(brand)
  return guides.get(slug)
}

export function canShowSetup(slug: string, role?: string) {
  return slug !== 'google_drive' || role === 'super_user'
}
