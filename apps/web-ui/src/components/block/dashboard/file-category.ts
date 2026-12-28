import type { FileCategory } from '@/lib/api/services/types/s3'

export type { FileCategory }

function lookup(groups: Partial<Record<FileCategory, string>>) {
  const result = new Map<string, FileCategory>()
  for (const category of Object.keys(groups) as FileCategory[]) {
    for (const token of groups[category]!.split(' ')) result.set(token, category)
  }
  return result
}

const extensions = lookup({
  pdf: 'pdf',
  document: 'doc docx txt md rtf pages odt',
  spreadsheet: 'xls xlsx csv numbers ods',
  presentation: 'ppt pptx key odp',
  archive: 'zip rar 7z tar gz bz2 xz tgz',
  image: 'png jpg jpeg gif webp svg heic bmp avif heif tif tiff',
  video: 'mp4 mov avi mkv webm m4v mpg mpeg',
  audio: 'mp3 wav ogg flac m4a aac opus',
  code: 'js jsx ts tsx json go py rb rs java html css scss sh yml yaml toml sql c cpp h php xml',
})

const mimeTypes = lookup({
  pdf: 'application/pdf',
  document:
    'text/plain text/markdown application/msword application/rtf application/vnd.openxmlformats-officedocument.wordprocessingml.document application/vnd.oasis.opendocument.text',
  spreadsheet:
    'text/csv application/vnd.ms-excel application/vnd.openxmlformats-officedocument.spreadsheetml.sheet application/vnd.oasis.opendocument.spreadsheet',
  presentation:
    'application/vnd.ms-powerpoint application/vnd.openxmlformats-officedocument.presentationml.presentation application/vnd.oasis.opendocument.presentation',
  archive:
    'application/zip application/gzip application/x-tar application/x-7z-compressed application/vnd.rar application/x-rar-compressed',
  code: 'application/json application/javascript text/javascript text/html text/css application/xml text/xml',
})

const googleTypes = lookup({
  document: 'application/vnd.google-apps.document',
  spreadsheet: 'application/vnd.google-apps.spreadsheet',
  presentation: 'application/vnd.google-apps.presentation',
})

// Native Google files can have arbitrary suffixes. For ordinary files
// prefer the known extension over provider MIME guesses.
export function fileCategory(fileName: string, contentType?: string): FileCategory {
  const mime = (contentType ?? '').split(';', 1)[0].trim().toLowerCase()
  const native = googleTypes.get(mime)
  if (native) return native
  const dot = fileName.lastIndexOf('.')
  const known = dot >= 0 && extensions.get(fileName.slice(dot + 1).toLowerCase())
  if (known) return known
  for (const media of ['image', 'video', 'audio'] as const) {
    if (mime.length > media.length + 1 && mime.startsWith(media + '/')) return media
  }
  return mimeTypes.get(mime) ?? 'other'
}
