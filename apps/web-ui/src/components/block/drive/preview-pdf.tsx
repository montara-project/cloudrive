import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist'
// Vite's ?url loader exports the asset URL, independent of the worker module exports.
// oxlint-disable-next-line import/default
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { useEffect, useRef, useState } from 'react'

import { PDFPageLoading, PDFControls } from './preview-loading'

GlobalWorkerOptions.workerSrc = worker
export default function PDF({ blob, fail }: { blob: Blob | undefined; fail: () => void }) {
  const [doc, setDoc] = useState<PDFDocumentProxy>()
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(100)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [rendered, setRendered] = useState<{ doc: PDFDocumentProxy; page: number; zoom: number }>()
  const busy = !rendered || rendered.doc !== doc || rendered.page !== page || rendered.zoom !== zoom
  useEffect(() => {
    let disposed = false
    if (!blob) return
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
        setRendered(undefined)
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
      <PDFControls
        page={page}
        total={doc?.numPages}
        zoom={zoom}
        setPage={setPage}
        setZoom={setZoom}
      />
      <div className="relative min-h-0 flex-1">
        {busy && <PDFPageLoading page={page} />}
        <div className="h-full overflow-auto" style={{ visibility: busy ? 'hidden' : undefined }}>
          <canvas aria-label={'Page ' + page} ref={canvas} className="mx-auto max-w-none" />
        </div>
      </div>
    </div>
  )
}
