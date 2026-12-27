import { IconMinus, IconPlus, IconMaximize, IconRotateClockwise } from '@tabler/icons-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { bindPreviewURL } from '@/lib/api/services/drive-preview'

import { Tool } from './preview-controls'
import { PreviewLoading } from './preview-loading'

export function Picture({
  blob,
  name,
  fail,
  thumb = false,
}: {
  blob: Blob | undefined
  name: string
  fail: () => void
  thumb?: boolean
}) {
  const [url, setUrl] = useState('')
  const viewport = useRef<HTMLDivElement>(null)
  const [bounds, setBounds] = useState({ width: 0, height: 0 })
  const [image, setImage] = useState({ width: 0, height: 0 })
  const [zoom, setZoom] = useState<number>()
  const [angle, setAngle] = useState(0)
  useLayoutEffect(() => {
    const el = viewport.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setBounds(entry.contentRect))
    observer.observe(el)
    return () => observer.disconnect()
  }, [url])
  useEffect(() => {
    if (!blob) return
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

  const sideways = angle % 180 !== 0
  const width = sideways ? image.height : image.width
  const height = sideways ? image.width : image.height
  const fit = width && height ? Math.min(bounds.width / width, bounds.height / height, 1) : 1
  const scale = zoom ?? fit
  const minimum = Math.min(fit, 0.1)
  const change = (factor: number) => setZoom(Math.max(minimum, Math.min(4, scale * factor)))
  useLayoutEffect(() => {
    const el = viewport.current
    if (!el) return
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2
    el.scrollTop = (el.scrollHeight - el.clientHeight) / 2
  }, [scale, angle])
  if (thumb)
    return url ? (
      <img className="mx-auto max-h-48 object-contain" alt={name} src={url} onError={fail} />
    ) : null
  return (
    <div className="flex h-full flex-col items-center gap-3 p-[12px] md:gap-5 md:p-6">
      <div ref={viewport} className="relative flex min-h-0 w-full flex-1 overflow-auto">
        {!image.width && <PreviewLoading kind="image" />}
        <div
          className="relative m-auto shrink-0 overflow-hidden"
          style={{ width: width * scale, height: height * scale }}
        >
          {url && (
            <img
              alt={name}
              src={url}
              onError={fail}
              onLoad={({ currentTarget: img }) => {
                if (img.naturalWidth && img.naturalHeight) {
                  setImage({ width: img.naturalWidth, height: img.naturalHeight })
                } else if (blob?.type === 'application/octet-stream') {
                  if (!blob) return
                  // SVGs without an intrinsic size can report zero in Firefox.
                  // Use the default replaced-element viewport without parsing the document.
                  setImage({ width: 300, height: 150 })
                } else fail()
              }}
              className="absolute top-1/2 left-1/2 max-w-none"
              style={{
                width: image.width * scale,
                height: image.height * scale,
                transform: 'translate(-50%, -50%) rotate(' + angle + 'deg)',
              }}
            />
          )}
        </div>
      </div>
      <div
        style={{ visibility: image.width ? undefined : 'hidden' }}
        role="group"
        aria-label="Image controls"
        className="flex max-w-full flex-wrap items-center justify-center rounded-xl border bg-background p-[4px] shadow-sm"
      >
        <Tool
          icon={IconMinus}
          label="Zoom out"
          aria-disabled={scale <= minimum}
          onClick={() => scale > minimum && change(0.8)}
        />
        <button
          title="Actual size"
          aria-label="Actual size"
          className="min-h-[40px] min-w-16 cursor-pointer rounded-lg text-sm tabular-nums hover:bg-muted"
          onClick={() => setZoom(1)}
        >
          {Math.max(1, Math.round(scale * 100))}%
        </button>
        <Tool
          icon={IconPlus}
          label="Zoom in"
          aria-disabled={scale >= 4}
          onClick={() => scale < 4 && change(1.25)}
        />
        <span className="mx-[4px] h-5 border-l" />
        <Tool icon={IconMaximize} label="Fit to window" onClick={() => setZoom(undefined)} />
        <Tool
          icon={IconRotateClockwise}
          label="Rotate clockwise"
          onClick={() => setAngle((angle + 90) % 360)}
        />
      </div>
    </div>
  )
}
