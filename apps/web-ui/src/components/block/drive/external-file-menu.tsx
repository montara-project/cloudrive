import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Spinner,
} from '@cloudrive/shared/ui'
import { IconDots, IconDownload } from '@tabler/icons-react'
import { lazy, Suspense, useImperativeHandle, useState, type Ref } from 'react'

import type { CategoryEntry } from '@/lib/api/services/types/s3'

import { googleFileLink } from '@/lib/category-sources'

import type { MenuHandle, useDriveActions } from './drive-actions'

import { format, readKey } from './preview-format'

const DrivePreview = lazy(() =>
  import('./drive-preview').then(({ DrivePreview }) => ({ default: DrivePreview }))
)

/** Read actions for a shared file. It is read by Google ID and never offers a change. */
export function ExternalFileMenu({
  ref,
  file,
  actions,
  quick,
}: {
  ref: Ref<Pick<MenuHandle, 'preview'>>
  file: CategoryEntry
  actions: ReturnType<typeof useDriveActions>
  quick: boolean
}) {
  const [preview, setPreview] = useState(false)
  useImperativeHandle(ref, () => ({ preview: () => setPreview(true) }))
  const { busy, pendingAction, run, wsId } = actions
  const key = readKey(file.name)
  const { filename } = format(file)
  const label = filename === file.name ? 'Download' : 'Download PDF'
  const working = pendingAction?.account === file.account_id && pendingAction.id === file.id
  const download = () =>
    void run({
      action: 'download',
      account: file.account_id,
      id: file.id,
      key,
      filename: key + filename.slice(file.name.length),
      readPath: file.id,
    })
  return (
    <>
      {quick && (
        <Button
          size="sm"
          variant="ghost"
          title={label}
          aria-label={'Download ' + file.name}
          className="core-action hidden @2xl:inline-flex [@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
          disabled={busy}
          onClick={download}
        >
          <IconDownload />
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className={quick ? 'core-action' : 'size-8'}
            title="More actions"
            aria-label={'Actions for ' + file.name}
            aria-busy={working}
            disabled={busy}
          >
            {working ? <Spinner /> : <IconDots />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setPreview(true)}>Preview</DropdownMenuItem>
          <DropdownMenuItem onSelect={download}>{label}</DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href={googleFileLink(file)} target="_blank" rel="noopener noreferrer">
              Buka di Google Drive
            </a>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {preview && (
        <Suspense fallback={null}>
          <DrivePreview
            byAccount={actions.byAccount}
            pendingAction={pendingAction}
            entry={file}
            entries={[]}
            wsId={wsId}
            prefix=""
            readPath={file.id}
            close={() => setPreview(false)}
            run={run}
          />
        </Suspense>
      )}
    </>
  )
}
