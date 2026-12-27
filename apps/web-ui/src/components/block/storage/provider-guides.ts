type Guide = {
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
        'Enable the Google Drive API in your project. Configure the consent screen and add your email as a test user if the app is in testing.',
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
    's3_compatible',
    {
      consoleLink: ['AWS S3 console', 'https://s3.console.aws.amazon.com/s3/'],
      steps: [
        'Choose or create a bucket in AWS or your S3 provider’s console. Give the access key permission to list the bucket, read, write and delete objects, and manage multipart uploads.',
        'Enter a display name and a unique external account ID, such as the bucket name.',
        'In Credentials, enter endpoint (host with optional port), bucket, access_key_id and secret_access_key as JSON.',
        'In Settings, optionally set region and root_prefix. TLS is on by default.',
      ],
      troubleshooting:
        'Omit https:// and paths from endpoint. Check the region and bucket if requests fail. The external ID alone does not select a bucket.',
    },
  ],
  [
    'mega',
    {
      consoleLink: ['MEGA account', 'https://mega.nz/fm/account'],
      steps: [
        'Sign in to MEGA and confirm the email address for the account you want to connect.',
        'Choose a display name, then enter the MEGA email and password. The email identifies the account in this workspace. Credentials are stored encrypted.',
        'Connect and open My Drive to verify access. Workspace members can read files in your Cloud Drive. Owners and admins can edit them and move them to the MEGA rubbish bin.',
        'To rotate credentials, supply a JSON object with email and password fields. Uploads are limited to 64 MiB per file.',
      ],
      troubleshooting:
        'Check the email and password in MEGA. Two-factor authentication (2FA) requires a code this form cannot send. Session limits or expired sessions can also block access. Review active sessions in MEGA and retry.',
      },
  ],
  [
    'pcloud',
    {
      consoleLink: ['pCloud account settings', 'https://my.pcloud.com/#page=settings'],
      steps: [
        'Check the data region in your pCloud account settings. Choose Europe (eapi.pcloud.com) or United States (api.pcloud.com).',
        'Enter a display name and a unique external account ID such as personal-eu.',
        'Use a pCloud API auth token if you already have one. Otherwise select email and password. Cloudrive encrypts these credentials.',
        'To restrict browsing, set root_prefix in Settings to an existing folder path relative to your account. Leave Settings empty for the entire account.',
      ],
      troubleshooting:
        'If access fails, check the region and rotate expired credentials. Two-factor sign-in may require an API auth token. Check folder spelling and omit leading and trailing slashes.',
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
        'Use the share name alone without slashes. For timeouts, check that the API server can reach the SMB port.',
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

export function providerGuide(slug: string) {
  return guides.get(slug)
}
