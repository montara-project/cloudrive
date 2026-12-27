import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist'
// Vite's ?url loader exports the asset URL, independent of the worker module exports.
// oxlint-disable-next-line import/default
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { useEffect, useRef, useState } from 'react'

GlobalWorkerOptions.workerSrc = worker
export default function PDF({ blob, fail }: { blob: Blob; fail: () => void }) {
  const [doc, setDoc] = useState<PDFDocumentProxy>()
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(100)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [rendered, setRendered] = useState<{ doc: PDFDocumentProxy; page: number; zoom: number }>()
  const busy = !rendered || rendered.doc !== doc || rendered.page !== page || rendered.zoom !== zoom
  useEffect(() => {
    let disposed = false
    let task: ReturnType<typeof getDocument> | undefined
    blob
      .arrayBuffer()
      .then(async (data) => {
        if (disposed) return
        task = getDocument({
          data,
          enableXfa: false,
          maxImageSize: 16000000,
          disableFontFace: true,
          useWasm: false,
          ...(import.meta.env.PROD
            ? {
                cMapUrl: '/pdf-resources/cmaps/',
                cMapPacked: true,
                standardFontDataUrl: '/pdf-resources/standard_fonts/',
                wasmUrl: '/pdf-resources/wasm/',
              }
            : {}),
        })
        const loaded = await task.promise
        if (!disposed) setDoc(loaded)
      })
      .catch(() => {
        if (!disposed) fail()
      })
    return () => {
      disposed = true
      void task?.destroy()
    }
  }, [blob, fail])
  useEffect(() => {
    if (!doc) return
    let disposed = false
    let cancel: (() => void) | undefined
    doc
      .getPage(page)
      .then(async (p) => {
        if (disposed) return
        const el = canvas.current!
        const base = p.getViewport({ scale: 1 })
        const width = (Math.min(1100, el.parentElement!.clientWidth - 16) * zoom) / 100
        const viewport = p.getViewport({
          scale: Math.min(
            (width / base.width) * 2,
            Math.sqrt(12000000 / (base.width * base.height)),
            8192 / Math.max(base.width, base.height)
          ),
        })
        el.width = viewport.width
        el.height = viewport.height
        el.style.width = width + 'px'
        const render = p.render({ canvas: el, viewport })
        cancel = () => render.cancel()
        await render.promise
        if (!disposed) {
          p.cleanup()
          setRendered({ doc, page, zoom })
        }
      })
      .catch(() => {
        if (!disposed) fail()
      })
    return () => {
      disposed = true
      cancel?.()
    }
  }, [doc, zoom, page, fail])
  return (
    <div className="flex h-full flex-col">
      <div className="flex max-h-[45%] flex-wrap items-center justify-center gap-1 overflow-auto p-1">
        <button aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          ‹
        </button>
        Page {page}/{doc?.numPages ?? '…'}
        <button
          aria-label="Next page"
          disabled={!doc || page >= doc.numPages}
          onClick={() => setPage(page + 1)}
        >
          ›
        </button>
        <button aria-label="Zoom out" onClick={() => setZoom(Math.max(25, zoom - 25))}>
          −
        </button>
        {zoom}%
        <button aria-label="Zoom in" onClick={() => setZoom(Math.min(300, zoom + 25))}>
          +
        </button>
      </div>
      {busy && <p role="status">Loading page…</p>}
      <div className="flex-1 overflow-auto">
        <canvas aria-label={'Page ' + page} ref={canvas} className="mx-auto max-w-none" />
      </div>
    </div>
  )
}
