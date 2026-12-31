import { IconLoader2 } from '@tabler/icons-react'
import { lazy, Suspense, useEffect, useState } from 'react'

import { mediaStream, PreviewConflictError } from '@/lib/api/services/drive-preview'
import { getStoredUser } from '@/lib/auth/token-storage'

import PreviewAudio from './preview-audio'
import { collectLimited } from './preview-audio-peaks'
import { mediaAllowed } from './preview-format'

const PreviewVideo = lazy(() => import('./preview-video'))

const current = () => getStoredUser<{ id: string }>()?.id
export default function Media({
  kind,
  ws,
  account,
  fileKey,
  id,
  readPath,
  fileSize,
  fail,
}: {
  kind: 'audio' | 'video'
  ws: string
  account: string
  fileKey: string
  id: string
  readPath?: string
  fileSize?: number | null
  fail: () => void
}) {
  const [conflict, setConflict] = useState('')
  const [src, setSrc] = useState('')
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function start() {
      const service = navigator.serviceWorker
      const user = current()
      if (!service || !user) throw Error()
      await service.register('/drive-media.js')
      const registration = await service.ready
      if (!service.controller)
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
          const allowed = () => mediaAllowed(grant, event.data.url, current(), Date.now())
          try {
            if (!allowed()) throw Error()
            const response = await mediaStream(
              ws,
              account,
              fileKey,
              id,
              event.data.range,
              signal,
              readPath
            )
            if (!allowed() || signal.aborted) {
              await response.data.cancel()
              throw Error()
            }
            const headers: Record<string, string> = {
              'Cache-Control': 'private, no-store',
              'X-Content-Type-Options': 'nosniff',
            }
            for (const name of [
              'content-length',
              'content-range',
              'accept-ranges',
              'content-type',
            ]) {
              const value = response.headers[name]
              if (value) headers[name] = String(value)
            }
            port.postMessage({ status: response.status, headers, stream: response.data }, [
              response.data,
            ])
          } catch (error) {
            if (error instanceof PreviewConflictError && !signal.aborted && allowed()) {
              setConflict(error.message)
              controller.abort()
              port.postMessage({ status: 409, headers: { 'Cache-Control': 'private, no-store' } })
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
  }, [kind, ws, account, fileKey, id, readPath, fail])
  if (conflict)
    return (
      <p role="alert" className="mx-auto max-w-sm p-6 text-center text-sm">
        {conflict}
      </p>
    )
  const loadedMetadata = () => setLoaded(true)
  // Authenticated page fetch for the wave only; playback keeps the SW path.
  const loadWave = async (signal: AbortSignal) =>
    collectLimited(
      (await mediaStream(ws, account, fileKey, id, null, signal, readPath)).data,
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
            <PreviewVideo src={src} label={fileKey} loaded={loadedMetadata} fail={fail} />
          </Suspense>
        ) : (
          <PreviewAudio
            src={src}
            label={fileKey}
            loaded={loadedMetadata}
            fail={fail}
            loadWave={loadWave}
            fileSize={fileSize}
          />
        ))}
    </div>
  )
}
