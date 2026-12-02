export const META_URL = 'https://docs.cloudrive.us.ci'
export const META_TITLE = 'Cloudrive Docs'
export const META_DESCRIPTION =
  'Documentation for Cloudrive — unified drive, REST API, and S3-compatible gateway across Google Drive, Dropbox, OneDrive, and S3.'
export const META_IMAGE = '/static/images/cloudrive.png'

const SITE_NAME = 'Cloudrive'

type HeadMeta = Record<string, string | number | boolean | undefined>
type HeadLink = Record<string, string | undefined>

export function rootHead(): { meta: HeadMeta[]; links: HeadLink[]; scripts: HeadMeta[] } {
  return {
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
    ],
    links: [
      { rel: 'icon', href: '/favicon/favicon.ico' },
      { rel: 'apple-touch-icon', href: '/favicon/apple-touch-icon.png' },
    ],
    scripts: [
      {
        src: 'https://analytics.masb0ymas.com/script.js',
        defer: true,
        'data-website-id': '3b1faaaa-6b76-4c63-8621-6547a3ab5771',
      },
    ],
  }
}

export type DocsHeadData = {
  urlPath: string
  title: string
  description?: string
}

export function docsHead(data: DocsHeadData): { meta: HeadMeta[]; links: HeadLink[] } {
  const description = data.description ?? META_DESCRIPTION
  const title = data.urlPath === '/' ? META_TITLE : `${data.title} | ${META_TITLE}`
  const canonical = META_URL + data.urlPath

  return {
    meta: [
      { title },
      { name: 'description', content: description },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:url', content: canonical },
      { property: 'og:siteName', content: SITE_NAME },
      { property: 'og:image', content: META_URL + META_IMAGE },
      { property: 'og:image:alt', content: 'Cloudrive logo' },
      { property: 'og:locale', content: 'en_US' },
      { property: 'og:type', content: data.urlPath === '/' ? 'website' : 'article' },
      { name: 'twitter:card', content: 'summary' },
      { name: 'twitter:title', content: title },
      { name: 'twitter:description', content: description },
      { name: 'twitter:image', content: META_URL + META_IMAGE },
    ],
    links: [{ rel: 'canonical', href: canonical }],
  }
}
