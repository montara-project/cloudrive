import { useIsMobile } from '@cloudrive/shared/hooks'
import { Dialog, DialogContent, DialogTitle } from '@cloudrive/shared/ui'
import { IconDownload, IconInfoCircle, IconLoader2, IconX } from '@tabler/icons-react'
import { useQueries, useQuery } from '@tanstack/react-query'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  Component,
  type ReactNode,
} from 'react'

import type { DriveEntry, DriveAction } from '@/lib/api/services/types/s3'

import { previewQuery } from '@/lib/api/queries/drive-preview'
import { PreviewConflictError } from '@/lib/api/services/drive-preview'
import { externalSource, googleFileLink } from '@/lib/category-sources'

import type { Target } from './drive-destination-picker'
import type { Marks } from './preview-host'

import FileIcon from '../dashboard/file-icon'
import { usePreviewActions } from './preview-actions'
import { Tool, Details, Pager, typeLabel, type Navigation } from './preview-controls'
import { format, readKey, step } from './preview-format'
import { PreviewLoading } from './preview-loading'
import { Picture } from './preview-picture'
import { afterTrash, editing } from './triage'

const PDF = lazy(() => import('./preview-pdf'))
const TextView = lazy(() => import('./preview-text'))
const Archive = lazy(() => import('./preview-archive'))
const Media = lazy(() => import('./preview-media'))
type Props = {
  targets?: Target[]
  selection?: Marks
  byAccount?: ReadonlyMap<string, { brand?: string }>
  pendingAction?: DriveAction
  navigation?: Navigation
  readPath?: string
  wsId: string
  entry: DriveEntry | undefined
  entries: DriveEntry[]
  prefix: string
  close: () => void
  run: (request: DriveAction) => void
}
type Source = { file: DriveEntry; ws: string; fileKey: string; readPath?: string }
function Fallback({
  file,
  ws,
  fileKey,
  readPath,
  message,
  conflict,
}: { message: string; conflict: boolean } & Source) {
  const [broken, setBroken] = useState(false)
  const href = googleFileLink(file)
  const fail = useCallback(() => setBroken(true), [])
  const thumb = useQuery({
    ...previewQuery(ws, file.account_id, fileKey, file.id, 2, true, readPath),
    enabled: !conflict && file.provider_slug === 'google_drive' && !!file.id,
  })
  return (
    <section className="mx-auto flex min-h-full max-w-sm flex-col items-center justify-center gap-3 p-3 text-center wrap-anywhere md:p-6">
      {!conflict && thumb.data && !broken ? (
        <>
          <Picture blob={thumb.data} name={file.name} fail={fail} thumb />
          <p>Google Drive thumbnail</p>
        </>
      ) : (
        <FileIcon
          fileName={file.name}
          contentType={file.content_type}
          className="mb-2 size-10 md:size-16 rounded-2xl border bg-background shadow-sm [&_svg]:size-8"
        />
      )}
      <h3 className="font-semibold">Preview unavailable</h3>
      <p role="alert" className="text-sm text-muted-foreground">
        {message}
      </p>
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="font-bold text-primary hover:underline"
        >
          Buka di Google Drive
        </a>
      )}
    </section>
  )
}

class Boundary extends Component<{ children: ReactNode; fallback: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

function usePreviewContent(source?: Source) {
  const options = source && format(source.file)
  const queries: ReturnType<typeof previewQuery>[] =
    source && options && !['video', 'audio', 'fallback'].includes(options.kind)
      ? [
          previewQuery(
            source.ws,
            source.file.account_id,
            source.fileKey,
            source.file.id,
            options.limit,
            false,
            source.readPath
          ),
        ]
      : []
  const [result] = useQueries({ queries })
  return { data: result?.data, error: result?.error }
}

function Viewer({
  content,
  ...source
}: Source & { content: ReturnType<typeof usePreviewContent> }) {
  const { file, ws, fileKey } = source
  const { kind, extension } = format(file)
  const { data, error } = content
  const loading = <PreviewLoading kind={kind} />
  const [failed, setFailed] = useState(false)
  const fail = useCallback(() => setFailed(true), [])
  const fallback = (
    <Fallback
      {...source}
      conflict={error instanceof PreviewConflictError}
      message={
        error?.message ??
        (kind === 'fallback'
          ? 'No full preview for this format.'
          : 'Could not display this file. Check its format or download it.')
      }
    />
  )
  if (kind === 'fallback' || failed || error) return fallback
  return (
    <Boundary fallback={fallback}>
      <Suspense fallback={loading}>
        {kind === 'video' || kind === 'audio' ? (
          <Media
            kind={kind}
            ws={ws}
            account={file.account_id}
            fileKey={fileKey}
            id={file.id}
            readPath={source.readPath}
            fileSize={file.size}
          />
        ) : kind === 'image' ? (
          <Picture blob={data} name={file.name} fail={fail} />
        ) : kind === 'pdf' && (!data || data.type === 'application/pdf') ? (
          <PDF blob={data} fail={fail} />
        ) : !data ? (
          loading
        ) : kind === 'archive' && data.type === 'application/zip' ? (
          <Archive blob={data} extension={extension} fail={fail} />
        ) : kind === 'text' && data.type === 'text/plain' ? (
          <TextView blob={data} extension={extension} fail={fail} />
        ) : (
          fallback
        )}
      </Suspense>
    </Boundary>
  )
}

export function DrivePreview({
  targets,
  selection,
  byAccount,
  wsId,
  entry,
  entries,
  prefix,
  close,
  run,
  readPath: trail,
  navigation,
  pendingAction,
}: Props) {
  const mobile = useIsMobile()
  const infoButton = useRef<HTMLButtonElement>(null)
  const closeDetails = useRef<HTMLButtonElement>(null)
  const opener = useRef(document.activeElement)
  const viewer = useRef<HTMLDivElement>(null)
  const [list, setList] = useState(() =>
    !entry || trail || navigation ? [] : entries.includes(entry) ? entries : [entry]
  )
  const [index, setIndex] = useState(() => (entry ? Math.max(0, list.indexOf(entry)) : 0))
  const [info, setInfo] = useState(false)
  const file = navigation || trail ? entry : list[index]
  const readPath = trail ?? (file && externalSource(file) ? file.id : undefined)
  const quick = usePreviewActions(
    wsId,
    trail && file ? { ...file, read_only: true } : file,
    prefix,
    () => {
      const next = afterTrash(index, list.length)
      if (next < 0) return close()
      setList(list.filter((_, i) => i !== index))
      setIndex(next)
    },
    viewer,
    targets,
    selection
  )
  const options = file && format(file)
  const key = !file ? '' : readPath ? readKey(file.name) : (file.prefix ?? prefix) + file.name
  const downloading =
    pendingAction?.action === 'download' &&
    pendingAction.account === file?.account_id &&
    pendingAction.key === key &&
    pendingAction.id === file?.id
  const content = usePreviewContent(file && { file, ws: wsId, fileKey: key, readPath })
  const label = file && typeLabel(file, content.data?.type)
  const pager: Navigation = navigation ?? {
    index,
    total: trail ? 1 : list.length,
    move: (by) => !quick.busy && setIndex((i) => Math.max(0, Math.min(list.length - 1, i + by))),
  }
  const sheet = mobile && info && !!file
  useEffect(() => {
    if (sheet) closeDetails.current?.focus()
  }, [sheet])
  function toggleDetails() {
    if (info) requestAnimationFrame(() => infoButton.current?.focus())
    setInfo((value) => !value)
  }
  return (
    <Dialog open>
      <DialogContent
        ref={viewer}
        variant="fullscreen"
        showCloseButton={false}
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (opener.current instanceof HTMLElement) opener.current.focus()
        }}
        onPointerDownOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          event.preventDefault()
          if (quick.dialog || editing(event.target as HTMLElement)) return
          if (info) toggleDetails()
          else close()
        }}
        onKeyDownCapture={(event) => {
          if (
            quick.dialog ||
            editing(event.target as HTMLElement) ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey ||
            event.key.toLowerCase() !== 'i'
          )
            return
          event.stopPropagation()
          if (!event.repeat) toggleDetails()
        }}
        onKeyDown={(event) => {
          if (
            quick.dialog ||
            editing(event.target as HTMLElement) ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey
          )
            return
          const inPlayer = !!(event.target as HTMLElement).closest?.('[data-media-player]')
          if (sheet) return
          if (
            !inPlayer &&
            ['Delete', 'm', 's', ' '].includes(
              event.key.length === 1 ? event.key.toLowerCase() : event.key
            )
          ) {
            if (event.repeat || quick.busy || quick.shortcut?.(event.key)) event.preventDefault()
            return
          }
          for (
            let el = event.target as HTMLElement;
            el && el !== event.currentTarget;
            el = el.parentElement!
          ) {
            if (
              el.scrollWidth > el.clientWidth &&
              ['auto', 'scroll'].includes(getComputedStyle(el).overflowX)
            )
              return
          }
          const by = step(event.key, (event.target as HTMLElement).tagName, inPlayer)
          if (by && pager.index + by >= 0 && pager.index + by < pager.total) {
            event.preventDefault()
            pager.move(by)
          }
        }}
        className="@container inset-0 h-dvh w-full overflow-hidden border-0 p-0 font-nunito text-foreground sm:rounded-none"
      >
        <header
          inert={sheet}
          className="scrollbar-seamless grid max-h-[65dvh] shrink-0 overflow-auto grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 border-b px-2 py-2 @3xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:px-5"
        >
          <div className="flex min-w-0 items-center gap-2 @max-[19rem]:col-span-2 md:gap-3">
            {file && <FileIcon fileName={file.name} contentType={file.content_type} />}
            <div className="min-w-0">
              <DialogTitle
                aria-live="polite"
                title={file?.name}
                className="truncate text-base md:text-sm font-semibold"
              >
                {file?.name ?? 'Preview'}
              </DialogTitle>
              <p className="truncate text-xs text-muted-foreground" title={label}>
                {label}
              </p>
            </div>
          </div>
          <div className="col-span-2 row-start-2 mt-1 border-t pt-1 @3xl:col-span-1 @3xl:row-start-auto @3xl:mt-0 @3xl:border-none @3xl:pt-0">
            <Pager {...pager} />
          </div>
          <div className="flex flex-wrap items-center justify-end max-sm:col-span-2 max-sm:justify-center md:gap-1">
            {quick.buttons}
            {file && options?.download && (
              <Tool
                icon={downloading ? IconLoader2 : IconDownload}
                disabled={downloading}
                aria-busy={downloading}
                label={downloading ? 'Downloading…' : 'Download'}
                onClick={() =>
                  run({
                    account: file.account_id,
                    key,
                    id: file.id,
                    action: 'download',
                    filename: readPath
                      ? key + options.filename.slice(file.name.length)
                      : options.filename,
                    readPath,
                  })
                }
              />
            )}
            <Tool
              ref={infoButton}
              icon={IconInfoCircle}
              label="Details"
              disabled={!file}
              aria-expanded={info}
              aria-keyshortcuts="i"
              onClick={toggleDetails}
            />
            <span className="mx-1 h-5 border-l md:mx-2" />
            <Tool icon={IconX} label="Close preview" autoFocus onClick={close} />
          </div>
        </header>
        <div className="relative flex min-h-0 flex-1">
          <div
            inert={sheet}
            key={JSON.stringify([wsId, readPath, file?.account_id, file?.id, key, index])}
            className="scrollbar-seamless relative min-w-0 flex-1 overflow-auto bg-muted/50 [&_button:not([data-media-player]_button)]:min-h-[40px] [&_button:not([data-media-player]_button)]:min-w-[40px] [&_button:not([data-media-player]_button)]:cursor-pointer [&_button:not([data-media-player]_button)]:rounded-lg [&_button:not([data-media-player]_button)]:px-[6px] [&_button:not([data-media-player]_button)]:text-sm [&_button:not([data-media-player]_button):hover]:bg-muted [&_button:not([data-media-player]_button):disabled]:opacity-40"
          >
            {file ? (
              <Viewer content={content} ws={wsId} file={file} fileKey={key} readPath={readPath} />
            ) : (
              <PreviewLoading />
            )}
          </div>
          {info && file && (
            <>
              <button
                type="button"
                tabIndex={-1}
                aria-label="Close details"
                className="absolute inset-0 bg-black/20 md:hidden"
                onClick={toggleDetails}
              />
              <Details
                brand={byAccount?.get(file.account_id)?.brand}
                closeRef={closeDetails}
                file={file}
                close={toggleDetails}
              />
            </>
          )}
        </div>
      </DialogContent>
      {quick.overlay}
    </Dialog>
  )
}
