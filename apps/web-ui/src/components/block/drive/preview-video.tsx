import { Video, VideoPlayer, VideoSkin } from '@videojs/react/video'
import '@videojs/react/video/skin.css'
import { useEffect, useRef, type CSSProperties } from 'react'

// Shared Video.js player for drive and pool video previews, on the
// same-origin service-worker URL, so range requests stay in drive-media.js.
export default function PreviewVideo({
  src,
  label,
  loaded,
  fail,
}: {
  src: string
  label: string
  loaded: () => void
  fail: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  // The lazy reveal can miss early events, so read the element on mount.
  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    if (el.error) fail()
    else if (el.readyState > 0) loaded()
  }, [fail, loaded])
  // Capture-stop contextmenu so the skin menu never opens; the browser menu shows.
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const stop = (event: Event) => event.stopPropagation()
    el.addEventListener('contextmenu', stop, true)
    return () => el.removeEventListener('contextmenu', stop, true)
  }, [])
  return (
    <div
      ref={wrapRef}
      data-media-player
      className="h-full max-h-[720px] min-h-0 w-full max-w-[1280px] min-w-0"
    >
      <VideoPlayer>
        <VideoSkin
          className="h-full max-h-full w-full [--media-accent-color:#0078d4] dark:[--media-accent-color:var(--primary)]"
          style={
            {
              '--media-accent-text-color': 'var(--primary-foreground)',
              '--media-border-radius': '0.75rem',
            } as CSSProperties
          }
        >
          <Video
            ref={videoRef}
            aria-label={label}
            src={src}
            playsInline
            preload="metadata"
            className="max-h-full w-full"
            onLoadedMetadata={loaded}
            onError={fail}
          />
        </VideoSkin>
      </VideoPlayer>
    </div>
  )
}
