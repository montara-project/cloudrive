export namespace Models {
  export type User = import('./user').User
  export type NotificationPrefs = import('./user').NotificationPrefs
  export type GeneralPrefs = import('./user').GeneralPrefs
  export type GeneralLanguage = import('./user').GeneralLanguage
  export type GeneralDateFormat = import('./user').GeneralDateFormat
  export type SharingPrefs = import('./user').SharingPrefs
  export type SharingValidDays = import('./user').SharingValidDays
  export type PrivacyPrefs = import('./user').PrivacyPrefs
  export type NotificationDigest = import('./user').NotificationDigest
  export type Organization = import('./organization').Organization
  export type Workspace = import('./workspace').Workspace
  export type OrganizationMember = import('./member').OrganizationMember
  export type WorkspaceMember = import('./member').WorkspaceMember
  export type OrganizationInvitation = import('./invitation').OrganizationInvitation
  export type StorageAccount = import('./storage-account').StorageAccount
  export type Provider = import('./provider').Provider
  export type S3Credential = import('./s3').S3Credential
  export type S3Bucket = import('./s3').S3Bucket
  export type ConnectApp = import('./connect').ConnectApp
  export type OnboardingSurvey = import('./onboarding-survey').OnboardingSurvey
}
