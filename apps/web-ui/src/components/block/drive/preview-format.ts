import type { DriveEntry } from '@/lib/api/services/types/s3'

export const ext = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase()
export function format(file: DriveEntry) {
  const native =
    file.provider_slug === 'google_drive' &&
    file.content_type?.startsWith('application/vnd.google-apps.')
  const pdf =
    native &&
    ['document', 'spreadsheet', 'presentation', 'drawing'].includes(
      file.content_type?.split('.').pop() ?? ''
    )
  const filename = file.name + (pdf ? '.pdf' : '')
  const extension = ext(filename)
  const has = (group: string) => group.split(' ').includes(extension)
  const kind =
    native && !pdf
      ? 'fallback'
      : has('mp4 m4v mov webm ogv')
        ? 'video'
        : has('mp3 wav ogg oga m4a flac opus')
          ? 'audio'
          : has('png jpg jpeg webp gif bmp ico avif svg')
            ? 'image'
            : extension === 'pdf'
              ? 'pdf'
              : has('docx xlsx pptx odt ods odp odg zip')
                ? 'archive'
                : has(
                      'txt log md markdown html htm xml css scss json yaml yml csv tsv js jsx ts tsx mjs cjs go py rs c cpp h hpp cs java php rb sh bash sql toml ini env conf lua swift kt vue svelte graphql diff r tex'
                    )
                  ? 'text'
                  : 'fallback'
  const limit =
    kind === 'pdf' ? 32 : kind === 'image' && extension !== 'svg' ? 24 : kind === 'archive' ? 12 : 2
  return { filename, extension, kind, limit, download: !native || pdf }
}
export function step(key: string, tag: string) {
  if (['AUDIO', 'VIDEO', 'INPUT', 'TEXTAREA'].includes(tag)) return 0
  return key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0
}
export function mediaAllowed(
  grant: { url: string; user: string; until: number },
  url: string,
  user: string | undefined,
  now: number
) {
  return !!user && grant.user === user && grant.url === url && now < grant.until
}
