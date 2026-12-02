import type { Metadata } from 'next'

/** The marketing site's canonical origin; the worker also answers on other hosts. */
export const META_URL = 'https://cloudrive.us.ci'
export const META_TITLE = 'Cloudrive - All your clouds. One drive.'
export const META_DESCRIPTION =
  'Cloudrive centers every file from Google Drive, Dropbox, OneDrive, S3, and 12+ other services into a single searchable, syncable drive.'
export const META_IMAGE = '/static/images/cloudrive.png'
export const META_KEYWORDS =
  'cloud storage, file sync, unified drive, Google Drive, Dropbox, OneDrive, S3'

const SITE_NAME = 'Cloudrive'

/** Site-wide defaults, set once on the root layout. */
export const META: Metadata = {
  metadataBase: new URL(META_URL),
  title: { default: META_TITLE, template: `%s — ${SITE_NAME}` },
  description: META_DESCRIPTION,
  keywords: META_KEYWORDS,
  applicationName: SITE_NAME,
  openGraph: {
    siteName: SITE_NAME,
    images: [{ url: META_IMAGE, width: 1200, height: 630, alt: META_TITLE }],
    locale: 'en_US',
    type: 'website',
  },
  twitter: { card: 'summary_large_image', images: [META_IMAGE] },
  icons: {
    icon: '/favicon/favicon.ico',
    shortcut: '/favicon/favicon.ico',
    apple: '/favicon/apple-touch-icon.png',
  },
}

/** One page's metadata. Leave out `title` to use the site default. */
export function pageMeta({
  title,
  description = META_DESCRIPTION,
  path,
}: {
  title?: string
  description?: string
  path: string
}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { ...META.openGraph, url: path },
  }
}
