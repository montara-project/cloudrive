import type { Metadata } from 'next'

import { META, META_DESCRIPTION, META_IMAGE, META_URL } from '@/lib/constants/meta'
import { DOCS_URL, GITHUB_URL } from '@/lib/constants/site'

import { version } from '../package.json'
import './globals.css'

export const metadata: Metadata = META

// `<` is escaped so no string in the data can close the <script> early.
const jsonLd = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'Cloudrive',
  description: META_DESCRIPTION,
  url: META_URL,
  image: META_URL + META_IMAGE,
  applicationCategory: 'UtilitiesApplication',
  operatingSystem: 'Web, Linux, macOS, Windows (Docker)',
  softwareVersion: version,
  author: { '@type': 'Organization', name: 'Montara Projects', url: GITHUB_URL },
  codeRepository: GITHUB_URL,
  sameAs: [GITHUB_URL, DOCS_URL],
}).replace(/</g, '\\u003c')

const FONTS_URL =
  'https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800;900&family=Geist+Mono:wght@400;700&display=swap'

const jsInit = `document.documentElement.classList.add('js')`

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="theme-color" content="#0078d4" />
        <link href="https://fonts.googleapis.com" rel="preconnect" />
        <link crossOrigin="" href="https://fonts.gstatic.com" rel="preconnect" />
        <link href={FONTS_URL} rel="stylesheet" />
        <script
          defer
          src="https://analytics.masb0ymas.com/script.js"
          data-website-id="3b1faaaa-6b76-4c63-8621-6547a3ab5771"
        ></script>
        <script dangerouslySetInnerHTML={{ __html: jsInit }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      </head>
      <body className="bg-background font-sans text-foreground antialiased">{children}</body>
    </html>
  )
}
