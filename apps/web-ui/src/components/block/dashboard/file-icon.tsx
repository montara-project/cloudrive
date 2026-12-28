import { cn } from '@cloudrive/shared/lib'
import {
  IconFile,
  IconPresentation,
  IconFileCode,
  IconFileTypeDoc,
  IconFileTypePdf,
  IconFileTypeXls,
  IconFileTypeZip,
  IconMusic,
  IconPhoto,
  IconVideo,
} from '@tabler/icons-react'

import { fileCategory, type FileCategory } from './file-category'

type FileIconProps = {
  fileName: string
  contentType?: string
  className?: string
}

type FileKind = {
  Icon: typeof IconFile
  className: string
}

const FILE_KINDS: Record<FileCategory, FileKind> = {
  pdf: { Icon: IconFileTypePdf, className: 'bg-red-50 text-red-500 dark:bg-red-950/50' },
  document: { Icon: IconFileTypeDoc, className: 'bg-blue-50 text-blue-500 dark:bg-blue-950/50' },
  spreadsheet: {
    Icon: IconFileTypeXls,
    className: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50',
  },
  presentation: {
    Icon: IconPresentation,
    className: 'bg-orange-50 text-orange-600 dark:bg-orange-950/50',
  },
  archive: { Icon: IconFileTypeZip, className: 'bg-amber-50 text-amber-600 dark:bg-amber-950/50' },
  image: { Icon: IconPhoto, className: 'bg-violet-50 text-violet-500 dark:bg-violet-950/50' },
  video: { Icon: IconVideo, className: 'bg-rose-50 text-rose-500 dark:bg-rose-950/50' },
  audio: { Icon: IconMusic, className: 'bg-cyan-50 text-cyan-600 dark:bg-cyan-950/50' },
  code: { Icon: IconFileCode, className: 'bg-sky-50 text-sky-600 dark:bg-sky-950/50' },
  other: { Icon: IconFile, className: 'bg-muted text-muted-foreground' },
}

/**
 * FileIcon renders the tinted glyph for a file's extension. Content type is
 * the fallback signal for keyless/object stores whose names carry no
 * extension.
 */
export default function FileIcon({ fileName, contentType, className }: FileIconProps) {
  const kind = FILE_KINDS[fileCategory(fileName, contentType)]

  return (
    <div
      className={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-lg',
        kind.className,
        className
      )}
    >
      <kind.Icon className="size-4.5" />
    </div>
  )
}
