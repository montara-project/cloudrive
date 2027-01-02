import dropbox from '@/assets/dropbox.svg'
import googleDrive from '@/assets/googleDrive.svg'
import local from '@/assets/local.svg'
import networkShare from '@/assets/networkShare.svg'
import oneDrive from '@/assets/oneDrive.svg'
import s3Compatible from '@/assets/s3Compatible.svg'

export const connectionProviders = new Map([
  [
    'google_drive',
    { name: 'Google Drive', src: googleDrive, signIn: 'Google', method: 'Sign in with Google' },
  ],
  [
    'onedrive',
    { name: 'OneDrive', src: oneDrive, signIn: 'Microsoft', method: 'Sign in with Microsoft' },
  ],
  ['dropbox', { name: 'Dropbox', src: dropbox, signIn: 'Dropbox', method: 'Sign in with Dropbox' }],
  ['s3_compatible', { name: 'S3 compatible', src: s3Compatible, method: 'Bucket and access keys' }],
  ['smb', { name: 'Network share', src: networkShare, method: 'SMB username and password' }],
  ['local', { name: 'Local', src: local, method: 'Local folder' }],
])
