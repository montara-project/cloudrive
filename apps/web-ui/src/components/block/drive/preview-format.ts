import type { DriveEntry } from '@/lib/api/services/types/s3'

const zipFormats = [
  'docx xlsx pptx odt ods odp odg zip docm dotx dotm xlsm xltx xltm pptm ppsx ppsm potx potm ott',
  'ots otp otg epub jar war ear apk aab xpi cbz kmz whl vsix nupkg',
].join(' ')
const textFormats = [
  'txt log md markdown html htm xml css scss json yaml yml csv tsv js jsx ts tsx mjs cjs go py rs',
  'c cpp h hpp cs java php rb sh bash sql toml ini env conf lua swift kt vue svelte graphql diff r',
  'tex ipynb mdwn mkd rst adoc asciidoc org bib sty cls srt vtt ass ics vcf eml har jsonl ndjson',
  'jsonc json5 geojson topojson webmanifest map xhtml xsl xslt xsd rss atom kml gpx plist props',
  'config properties cfg editorconfig gitignore gitattributes dockerignore npmrc lock mod sum',
  'gradle tf tfvars hcl dockerfile makefile gemfile rakefile readme license changelog patch sass',
  'less styl astro mdx mts cts gql proto prisma dart scala kts groovy clj cljs edn fs fsx vb m mm',
  'cc cxx hh hxx cu zig nim d pas asm s pl pm tcl ex exs erl hrl hs jl elm sqlitedump pyi pyw rmd',
  'qmd zsh fish ps1 psm1 bat cmd nginx reg sub opml',
].join(' ')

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
  const packedText = has('tar gz tgz bz2 tbz tbz2')
  const kind =
    native && !pdf
      ? 'fallback'
      : has('mp4 m4v mov webm ogv')
        ? 'video'
        : has('mp3 wav ogg oga m4a flac opus wave m4b weba')
          ? 'audio'
          : has('png jpg jpeg webp gif bmp ico avif apng jpe jfif pjpeg pjp cur svg')
            ? 'image'
            : extension === 'pdf'
              ? 'pdf'
              : has(zipFormats)
                ? 'archive'
                : packedText || has(textFormats)
                  ? 'text'
                  : 'fallback'
  const limit =
    kind === 'pdf'
      ? 32
      : kind === 'image' && extension !== 'svg'
        ? 24
        : kind === 'archive' || packedText
          ? 12
          : 2
  return { filename, extension, kind, limit, download: !native || pdf }
}
export function step(key: string, tag: string, inPlayer = false) {
  if (inPlayer || ['AUDIO', 'VIDEO', 'INPUT', 'TEXTAREA'].includes(tag)) return 0
  return key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0
}
export function formatClock(seconds: number) {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = String(total % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}` : `${minutes}:${secs}`
}
export function mediaAllowed(
  grant: { url: string; user: string; until: number },
  url: string,
  user: string | undefined,
  now: number
) {
  return !!user && grant.user === user && grant.url === url && now < grant.until
}
