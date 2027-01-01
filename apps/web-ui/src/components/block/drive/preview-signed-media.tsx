import { Button } from '@cloudrive/shared/ui'
import { IconLoader2 } from '@tabler/icons-react'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'

import type { SignedMediaURL } from '@/lib/api/services/drive-preview'

import PreviewAudio from './preview-audio'

const PreviewVideo = lazy(() => import('./preview-video'))
const SLOW_AFTER = 10_000

// Plays a short-lived signed URL natively, so the browser makes its own range
// requests. `sign` and `loadWave` must be stable per file.
export default function SignedMedia({
  kind,
  label,
  fileSize,
  sign,
  loadWave,
}: {
  kind: 'audio' | 'video'
  label: string
  fileSize?: number | null
  sign: (signal: AbortSignal) => Promise<SignedMediaURL>
  loadWave: (signal: AbortSignal) => Promise<ArrayBuffer>
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const expires = useRef(Infinity)
  const resume = useRef<{ time: number; play: boolean } | null>(null)
  const [src, setSrc] = useState('')
  // A retry remounts the player; a renewal keeps it, so fullscreen survives.
  const [attempt, setAttempt] = useState(0)
  const [renewal, setRenewal] = useState(0)
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [pending, setPending] = useState(true)
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    sign(controller.signal)
      .then((signed) => {
        if (controller.signal.aborted) return
        expires.current = Date.now() + signed.expires_in * 1000
        setSrc(signed.url)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [sign, attempt, renewal])

  useEffect(() => {
    if (!pending || failed) return
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER)
    return () => {
      clearTimeout(timer)
      setSlow(false)
    }
  }, [pending, failed, attempt])

  const remember = useCallback(() => {
    const el = wrap.current?.querySelector<HTMLMediaElement>('audio, video')
    if (el && el.currentTime > 0) resume.current = { time: el.currentTime, play: !el.paused }
  }, [])
  const ready = useCallback(() => {
    setLoaded(true)
    setPending(false)
    const el = wrap.current?.querySelector<HTMLMediaElement>('audio, video')
    if (!el || !resume.current) return
    const { time, play } = resume.current
    resume.current = null
    el.currentTime = time
    if (play) void el.play().catch(() => {})
  }, [])
  // Playback can outlive the URL. Renew an expired one once, in place.
  const fail = useCallback(() => {
    remember()
    if (Date.now() < expires.current) {
      setFailed(true)
      return
    }
    expires.current = Infinity
    setPending(true)
    setRenewal((n) => n + 1)
  }, [remember])
  const retry = () => {
    remember()
    setSrc('')
    setFailed(false)
    setLoaded(false)
    setPending(true)
    setAttempt((n) => n + 1)
  }
  const settled = () => setPending(false)

  if (failed)
    return (
      <div className="mx-auto flex h-full max-w-sm flex-col items-center justify-center gap-3 p-6 text-center text-sm">
        <p role="alert">
          Could not play this file. Try again, refresh the folder and reopen it, or download it.
        </p>
        <Button type="button" variant="outline" onClick={retry}>
          Try again
        </Button>
      </div>
    )
  return (
    <div
      ref={wrap}
      className="relative flex h-full flex-col items-center justify-center gap-4"
      onWaitingCapture={() => setPending(true)}
      onPlayingCapture={settled}
      onCanPlayCapture={settled}
      onPauseCapture={settled}
    >
      {(!loaded || slow) && (
        <div
          className={
            loaded
              ? 'bg-background absolute top-3 z-10 flex items-center gap-2 rounded-lg border px-3 py-1 text-sm shadow-sm'
              : 'flex items-center gap-2 text-sm'
          }
        >
          <p role="status" className="flex items-center gap-2">
            <IconLoader2 aria-hidden className="size-4 motion-safe:animate-spin" />
            {slow ? 'This is taking longer than usual…' : 'Loading media…'}
          </p>
          {slow && (
            <Button type="button" variant="outline" size="sm" onClick={retry}>
              Try again
            </Button>
          )}
        </div>
      )}
      {src &&
        (kind === 'video' ? (
          <Suspense fallback={null}>
            <PreviewVideo key={attempt} src={src} label={label} loaded={ready} fail={fail} />
          </Suspense>
        ) : (
          <PreviewAudio
            key={attempt}
            src={src}
            label={label}
            loaded={ready}
            fail={fail}
            loadWave={loadWave}
            fileSize={fileSize}
          />
        ))}
    </div>
  )
}
