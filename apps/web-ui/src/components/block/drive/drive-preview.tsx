import { formatBytes } from '@cloudrive/shared/lib'
import { useQuery } from '@tanstack/react-query'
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
import { createPortal } from 'react-dom'

import type { DriveEntry, DriveAction } from '@/lib/api/services/types/s3'

import { previewQuery } from '@/lib/api/queries/drive-preview'
import { bindPreviewURL } from '@/lib/api/services/drive-preview'

import FileIcon from '../dashboard/file-icon'
import { format, step } from './preview-format'

const PDF = lazy(() => import('./preview-pdf'))
const TextView = lazy(() => import('./preview-text'))
const Archive = lazy(() => import('./preview-archive'))
const Media = lazy(() => import('./preview-media'))
const loading = (
  <p role="status" className="p-6 text-center">
    Loading preview…
  </p>
)
type Props = {
  readPath?: string
  wsId: string
  entry: DriveEntry
  entries: DriveEntry[]
  prefix: string
  close: () => void
  run: (request: DriveAction) => void
}
type Source = { file: DriveEntry; ws: string; fileKey: string; readPath?: string }
function details(file: DriveEntry) {
  return (
    <dl className="grid gap-2 text-sm wrap-anywhere">
      {Object.entries({
        Account: file.account_name,
        Size: file.size > 0 ? formatBytes(file.size) : 'Unknown or empty',
        Type: file.content_type || 'Unknown',
        Modified: new Date(file.last_modified).toLocaleString(),
      }).map(([label, value]) => (
        <div key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
function Picture({
  blob,
  name,
  fail,
  thumb = false,
}: {
  blob: Blob
  name: string
  fail: () => void
  thumb?: boolean
}) {
  const [url, setUrl] = useState('')
  const [zoom, setZoom] = useState(100)
  const [angle, setAngle] = useState(0)
  useEffect(() => {
    // SVG is only ever decoded as an image. A data URL avoids a same-origin
    // executable document even if someone opens the image in a separate tab.
    if (blob.type === 'application/octet-stream') {
      const reader = new FileReader()
      reader.onload = () => setUrl(String(reader.result))
      reader.onerror = fail
      reader.readAsDataURL(blob.slice(0, blob.size, 'image/svg+xml'))
      return () => reader.abort()
    }
    if (!/^image\/(png|jpeg|gif|bmp|webp|avif|x-icon)$/.test(blob.type)) {
      fail()
      return
    }
    return bindPreviewURL(blob, setUrl)
  }, [blob, fail])
  if (!url) return loading
  const img = (
    <img
      alt={name}
      src={url}
      onError={fail}
      className="mx-auto max-h-[72dvh] object-contain"
      style={{
        transform: 'rotate(' + angle + 'deg)',
        width: thumb ? 'auto' : zoom + '%',
        maxWidth: 'none',
        maxHeight: thumb ? '12rem' : zoom * 0.72 + 'dvh',
      }}
    />
  )
  return thumb ? (
    img
  ) : (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-center gap-3 p-2">
        <button aria-label="Zoom out" onClick={() => setZoom(Math.max(25, zoom - 25))}>
          −
        </button>
        {zoom}%
        <button aria-label="Zoom in" onClick={() => setZoom(Math.min(400, zoom + 25))}>
          +
        </button>
        <button onClick={() => setAngle((angle + 90) % 360)}>Rotate</button>
      </div>
      <div className="grid flex-1 place-items-center overflow-auto">{img}</div>
    </div>
  )
}

function Fallback({ file, ws, fileKey, readPath, message }: { message: string } & Source) {
  const [broken, setBroken] = useState(false)
  const fail = useCallback(() => setBroken(true), [])
  const thumb = useQuery({
    ...previewQuery(ws, file.account_id, fileKey, file.id, 2, true, readPath),
    enabled: file.provider_slug === 'google_drive' && !!file.id,
  })
  return (
    <section className="mx-auto max-w-sm space-y-4 p-6">
      {thumb.data && !broken ? (
        <>
          <Picture blob={thumb.data} name={file.name} fail={fail} thumb />
          <p>Google Drive thumbnail</p>
        </>
      ) : (
        <FileIcon fileName={file.name} contentType={file.content_type} />
      )}
      <p role="alert">{message}</p>
      {details(file)}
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

function Viewer(source: Source) {
  const { file, ws, fileKey } = source
  const { kind, extension, limit } = format(file)
  const media = kind === 'video' || kind === 'audio'
  const [failed, setFailed] = useState(false)
  const fail = useCallback(() => setFailed(true), [])
  const { data, error } = useQuery({
    ...previewQuery(ws, file.account_id, fileKey, file.id, limit, false, source.readPath),
    enabled: !media && kind !== 'fallback',
  })
  const fallback = (
    <Fallback
      {...source}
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
        {media ? (
          <Media
            kind={kind}
            ws={ws}
            account={file.account_id}
            fileKey={fileKey}
            id={file.id}
            readPath={source.readPath}
            fail={fail}
          />
        ) : !data ? (
          loading
        ) : kind === 'image' ? (
          <Picture blob={data} name={file.name} fail={fail} />
        ) : kind === 'pdf' && data.type === 'application/pdf' ? (
          <PDF blob={data} fail={fail} />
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

export function DrivePreview({ wsId, entry, entries, prefix, close, run, readPath }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [list] = useState(entries)
  const [index, setIndex] = useState(() => Math.max(0, list.indexOf(entry)))
  const [info, setInfo] = useState(false)
  const file = list[index] ?? entry
  const { filename, download } = format(file)
  const key = readPath
    ? file.name.replace(/[/\\\p{Cc}]/gu, '_').replace(/^\.{1,2}$|^\s*$/, 'file')
    : (file.prefix ?? prefix) + file.name
  useEffect(() => {
    const el = dialog.current!
    const prev = document.activeElement
    el.showModal()
    return () => {
      el.close()
      if (prev instanceof HTMLElement) prev.focus()
    }
  }, [])
  function move(by: number) {
    setIndex((i) => Math.max(0, Math.min(list.length - 1, i + by)))
  }
  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby="preview-title"
      onCancel={close}
      onKeyDown={(event) => {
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
        const by = step(event.key, (event.target as HTMLElement).tagName)
        if (by && !event.altKey && !event.ctrlKey && !event.metaKey) {
          event.preventDefault()
          move(by)
        }
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-background text-foreground backdrop:bg-black open:flex open:flex-col [&_button]:min-h-10 [&_button]:min-w-10 [&_button]:cursor-pointer [&_button]:rounded-md [&_button]:px-2 [&_button]:text-sm [&_button:hover]:bg-muted [&_button:disabled]:opacity-40"
    >
      <header className="flex flex-wrap items-center gap-1 border-b p-2">
        <h2
          id="preview-title"
          aria-live="polite"
          className="w-full truncate px-2 font-medium sm:w-0 sm:flex-1"
        >
          {file.name}
        </h2>
        <button aria-label="Previous file" aria-disabled={index === 0} onClick={() => move(-1)}>
          ←
        </button>
        <span className="text-xs">
          {index + 1}/{list.length}
        </span>
        <button
          aria-label="Next file"
          aria-disabled={index + 1 >= list.length}
          onClick={() => move(1)}
        >
          →
        </button>
        <button aria-expanded={info} onClick={() => setInfo(!info)}>
          Details
        </button>
        {download && (
          <button
            onClick={() =>
              run({
                account: file.account_id,
                key,
                id: file.id,
                action: 'download',
                filename: readPath ? key + filename.slice(file.name.length) : filename,
                readPath,
              })
            }
          >
            Download
          </button>
        )}
        <button aria-label="Close preview" autoFocus onClick={close}>
          ✕
        </button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
        <div className="min-w-0 flex-1 overflow-auto bg-muted/30">
          <Viewer key={index} ws={wsId} file={file} fileKey={key} readPath={readPath} />
        </div>
        {info && (
          <aside
            aria-label="File details"
            className="max-h-[30dvh] overflow-auto border-l p-4 md:max-h-full md:w-64"
          >
            {details(file)}
          </aside>
        )}
      </div>
    </dialog>,
    document.body
  )
}
