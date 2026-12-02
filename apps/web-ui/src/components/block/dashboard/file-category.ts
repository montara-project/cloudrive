export type FileCategory =
  | 'pdf'
  | 'document'
  | 'spreadsheet'
  | 'archive'
  | 'image'
  | 'video'
  | 'audio'
  | 'code'
  | 'other'

const EXTENSION_GROUPS: Array<{ category: FileCategory; extensions: string[] }> = [
  { category: 'pdf', extensions: ['pdf'] },
  { category: 'document', extensions: ['doc', 'docx', 'txt', 'md', 'rtf', 'pages'] },
  { category: 'spreadsheet', extensions: ['xls', 'xlsx', 'csv', 'numbers'] },
  { category: 'archive', extensions: ['zip', 'rar', '7z', 'tar', 'gz', 'bz2'] },
  { category: 'image', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic', 'bmp'] },
  { category: 'video', extensions: ['mp4', 'mov', 'avi', 'mkv', 'webm'] },
  { category: 'audio', extensions: ['mp3', 'wav', 'ogg', 'flac', 'm4a'] },
  {
    category: 'code',
    extensions: [
      'js',
      'jsx',
      'ts',
      'tsx',
      'json',
      'go',
      'py',
      'rb',
      'rs',
      'java',
      'html',
      'css',
      'scss',
      'sh',
      'yml',
      'yaml',
      'toml',
      'sql',
    ],
  },
]

const CATEGORY_BY_EXTENSION = new Map<string, FileCategory>(
  EXTENSION_GROUPS.flatMap(({ category, extensions }) =>
    extensions.map((ext) => [ext, category] as const)
  )
)

/**
 * FileCategory resolves a file's category from its extension, falling back to
 * the content type for object stores whose names carry no extension.
 */
export function fileCategory(fileName: string, contentType?: string): FileCategory {
  const extension = fileName.includes('.')
    ? fileName.split('.').pop()!.toLowerCase()
    : (contentType?.split('/').pop()?.toLowerCase() ?? '')

  return CATEGORY_BY_EXTENSION.get(extension) ?? 'other'
}
