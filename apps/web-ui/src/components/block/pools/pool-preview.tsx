import { IconDownload, IconExternalLink, IconLoader2, IconX } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'

import type { PoolFile } from '@/lib/api/models/pools'

import { poolQueries } from '@/lib/api/queries/pools'
import { PoolPreviewError, poolServices } from '@/lib/api/services/pools'
import { getStoredUser } from '@/lib/auth/token-storage'

import FileIcon from '../dashboard/file-icon'
import PreviewAudio from '../drive/preview-audio'
import { collectLimited } from '../drive/preview-audio-peaks'
import { Pager, Tool } from '../drive/preview-controls'
import { mediaAllowed, step } from '../drive/preview-format'
import { PreviewLoading } from '../drive/preview-loading'
import { Picture } from '../drive/preview-picture'
import { poolDriveUrl, poolPreviewFormat } from './pool-model'

const PreviewVideo = lazy(() => import('../drive/preview-video'))
const PDF = lazy(() => import('../drive/preview-pdf'))
const TextView = lazy(() => import('../drive/preview-text'))
const Archive = lazy(() => import('../drive/preview-archive'))

const currentUserId = () => getStoredUser<{ id: string }>()?.id

class PreviewBoundary extends Component<{ children: ReactNode; fallback: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

function PoolMedia({
  kind,
  wsId,
  poolId,
  fileId,
  folderId,
  name,
  fileSize,
  fail,
}: {
  kind: 'audio' | 'video'
  wsId: string
  poolId: string
  fileId: string
  folderId: string
  name: string
  fileSize?: number | null
  fail: () => void
}) {
  const [errorMsg, setErrorMsg] = useState('')
  const [src, setSrc] = useState('')
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function start() {
      const service = navigator.serviceWorker
      const user = currentUserId()
      if (!service || !user) throw Error()
      await service.register('/drive-media.js')
      const registration = await service.ready
      if (!service.controller) {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(reject, 5000)
          service.addEventListener(
            'controllerchange',
            () => {
              clearTimeout(timer)
              resolve()
            },
            { once: true, signal }
          )
          registration.active?.postMessage('claim-drive-media')
        })
      }
      if (signal.aborted) return
      const grant = {
        user,
        url: location.origin + '/_drive_media/' + crypto.randomUUID(),
        until: Date.now() + 2 * 60 * 60 * 1000,
      }
      service.addEventListener(
        'message',
        async (event) => {
          if (
            event.source !== service.controller ||
            event.data?.type !== 'drive-media' ||
            !event.ports[0]
          )
            return
          const port = event.ports[0]
          const allowed = () => mediaAllowed(grant, event.data.url, currentUserId(), Date.now())
          try {
            if (!allowed()) throw Error()
            const response = await poolServices.mediaStream(
              wsId,
              poolId,
              fileId,
              folderId,
              event.data.range,
              signal
            )
            if (!allowed() || signal.aborted) {
              await response.data.cancel()
              throw Error()
            }
            const headers: Record<string, string> = {
              'Cache-Control': 'private, no-store',
              'X-Content-Type-Options': 'nosniff',
            }
            for (const header of [
              'content-length',
              'content-range',
              'accept-ranges',
              'content-type',
            ]) {
              const value = response.headers[header]
              if (value) headers[header] = String(value)
            }
            port.postMessage({ status: response.status, headers, stream: response.data }, [
              response.data,
            ])
          } catch (error) {
            if (error instanceof PoolPreviewError && !signal.aborted && allowed()) {
              setErrorMsg(error.message)
              controller.abort()
              port.postMessage({
                status: error.status ?? 409,
                headers: { 'Cache-Control': 'private, no-store' },
              })
            } else port.postMessage(null)
          } finally {
            port.close()
          }
        },
        { signal }
      )
      setSrc(grant.url)
    }
    start().catch(() => {
      if (!signal.aborted) fail()
    })
    return () => controller.abort()
  }, [kind, wsId, poolId, fileId, folderId, fail])

  if (errorMsg) {
    return (
      <p role="alert" className="mx-auto max-w-sm p-6 text-center text-sm">
        {errorMsg}
      </p>
    )
  }
  const loadedMetadata = () => setLoaded(true)
  // Authenticated page fetch for the wave only; playback keeps the SW path.
  const loadWave = async (signal: AbortSignal) =>
    collectLimited(
      (await poolServices.mediaStream(wsId, poolId, fileId, folderId, null, signal)).data,
      signal
    )
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4">
      {!loaded && (
        <p role="status" className="flex items-center gap-2 text-sm">
          <IconLoader2 aria-hidden className="size-4 motion-safe:animate-spin" />
          Loading media…
        </p>
      )}
      {src &&
        (kind === 'video' ? (
          <Suspense fallback={null}>
            <PreviewVideo src={src} label={name} loaded={loadedMetadata} fail={fail} />
          </Suspense>
        ) : (
          <PreviewAudio
            src={src}
            label={name}
            loaded={loadedMetadata}
            fail={fail}
            loadWave={loadWave}
            fileSize={fileSize}
          />
        ))}
    </div>
  )
}

function PoolPreviewViewer({
  wsId,
  poolId,
  folderId,
  file,
}: {
  wsId: string
  poolId: string
  folderId: string
  file: PoolFile
}) {
  const options = poolPreviewFormat(file)
  const [failed, setFailed] = useState(false)
  const fail = useCallback(() => setFailed(true), [])
  const needsBlob = !['video', 'audio', 'fallback'].includes(options.kind)
  const query = useQuery({
    ...poolQueries.preview(wsId, poolId, file.id, folderId, options.limit),
    enabled: needsBlob,
  })

  const fallback = (
    <section className="mx-auto flex min-h-full max-w-sm flex-col items-center justify-center gap-3 p-4 text-center wrap-anywhere md:p-6">
      <FileIcon
        fileName={file.name}
        contentType={file.mime_type}
        className="mb-1 size-12 rounded-2xl border bg-background shadow-sm md:size-16 [&_svg]:size-8"
      />
      <h3 className="font-semibold">Preview unavailable</h3>
      <p role="alert" className="text-sm text-muted-foreground">
        {query.error?.message ??
          (options.kind === 'fallback'
            ? 'No in-app preview is available for this file format.'
            : 'Could not display this file. Download it or open it in Google Drive.')}
      </p>
      <a
        href={poolDriveUrl(file.id)}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 rounded-lg border bg-background px-3 py-2 text-sm font-medium hover:bg-accent"
      >
        <IconExternalLink className="size-4" />
        Open in Google Drive
      </a>
    </section>
  )

  if (options.kind === 'fallback' || failed || query.isError) return fallback
  const loading = <PreviewLoading kind={options.kind} />
  const data = query.data

  return (
    <PreviewBoundary fallback={fallback}>
      <Suspense fallback={loading}>
        {options.kind === 'video' || options.kind === 'audio' ? (
          <PoolMedia
            kind={options.kind}
            wsId={wsId}
            poolId={poolId}
            fileId={file.id}
            folderId={folderId}
            name={file.name}
            fileSize={file.size_bytes}
            fail={fail}
          />
        ) : options.kind === 'image' ? (
          <Picture blob={data} name={file.name} fail={fail} />
        ) : options.kind === 'pdf' && (!data || data.type === 'application/pdf') ? (
          <PDF blob={data} fail={fail} />
        ) : !data ? (
          loading
        ) : options.kind === 'archive' && data.type === 'application/zip' ? (
          <Archive blob={data} extension={options.extension} fail={fail} />
        ) : options.kind === 'text' && data.type === 'text/plain' ? (
          <TextView blob={data} extension={options.extension} fail={fail} />
        ) : (
          fallback
        )}
      </Suspense>
    </PreviewBoundary>
  )
}

type Props = {
  wsId: string
  poolId: string
  folderId: string
  entry: PoolFile
  entries: PoolFile[]
  downloadingId: string | null
  onDownload: (file: PoolFile) => void
  close: () => void
}

export function PoolPreview({
  wsId,
  poolId,
  folderId,
  entry,
  entries,
  downloadingId,
  onDownload,
  close,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [list] = useState(() => (entries.includes(entry) ? entries : [entry]))
  const [index, setIndex] = useState(() => Math.max(0, list.indexOf(entry)))
  const file = list[index] ?? entry
  const options = poolPreviewFormat(file)
  const downloading = downloadingId === file.id

  useEffect(() => {
    const el = dialog.current
    if (!el) return
    const prev = document.activeElement
    el.showModal()
    return () => {
      el.close()
      if (prev instanceof HTMLElement) prev.focus()
    }
  }, [])

  // Capture `i` in the player so its PiP hotkey never sees it; pool has no Details.
  useEffect(() => {
    const el = dialog.current
    if (!el) return
    const onKey = (event: KeyboardEvent) => {
      if (
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== 'i'
      )
        return
      if ((event.target as HTMLElement).closest?.('[data-media-player]')) event.stopPropagation()
    }
    el.addEventListener('keydown', onKey, true)
    return () => el.removeEventListener('keydown', onKey, true)
  }, [])

  const move = (by: -1 | 1) => setIndex((i) => Math.max(0, Math.min(list.length - 1, i + by)))

  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby="pool-preview-title"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        const inPlayer = !!(event.target as HTMLElement).closest?.('[data-media-player]')
        const by = step(event.key, (event.target as HTMLElement).tagName, inPlayer)
        if (by && index + by >= 0 && index + by < list.length) {
          event.preventDefault()
          move(by)
        }
      }}
      className="@container fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-background text-foreground backdrop:bg-black open:flex open:flex-col"
    >
      <header className="grid max-h-[65dvh] shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 overflow-auto border-b px-2 py-2 md:px-5 @3xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <div className="flex min-w-0 items-center gap-2 md:gap-3 @max-[19rem]:col-span-2">
          <FileIcon fileName={file.name} contentType={file.mime_type} />
          <div className="min-w-0">
            <h2
              id="pool-preview-title"
              aria-live="polite"
              title={file.name}
              className="truncate text-base font-semibold md:text-sm"
            >
              {file.name}
            </h2>
            <p className="truncate text-xs text-muted-foreground">{file.mime_type || 'File'}</p>
          </div>
        </div>
        <div className="col-span-2 row-start-2 mt-1 border-t pt-1 @3xl:col-span-1 @3xl:row-start-auto @3xl:mt-0 @3xl:border-none @3xl:pt-0">
          <Pager index={index} total={list.length} move={move} />
        </div>
        <div className="flex items-center justify-end md:gap-1 @max-[19rem]:col-span-2">
          {options.download && (
            <Tool
              icon={downloading ? IconLoader2 : IconDownload}
              disabled={downloading}
              aria-busy={downloading}
              label={downloading ? 'Downloading…' : 'Download'}
              onClick={() => onDownload(file)}
            />
          )}
          <a
            href={poolDriveUrl(file.id)}
            target="_blank"
            rel="noopener noreferrer"
            title="Open in Google Drive"
            aria-label="Open in Google Drive"
            className="inline-flex size-[40px] shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <IconExternalLink aria-hidden size={20} stroke={1.75} />
          </a>
          <span className="mx-1 h-5 border-l md:mx-2" />
          <Tool icon={IconX} label="Close preview" autoFocus onClick={close} />
        </div>
      </header>
      <div
        key={`${wsId}:${poolId}:${folderId}:${file.id}`}
        className="relative min-h-0 min-w-0 flex-1 overflow-auto bg-muted/50"
      >
        <PoolPreviewViewer wsId={wsId} poolId={poolId} folderId={folderId} file={file} />
      </div>
    </dialog>,
    document.body
  )
}
