import { Button, Slider, SliderThumb } from '@cloudrive/shared/ui'
import { IconPlayerPause, IconPlayerPlay, IconVolume, IconVolumeOff } from '@tabler/icons-react'
import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'

import { formatClock } from './preview-format'

const usable = (seconds: number) => (Number.isFinite(seconds) && seconds > 0 ? seconds : 0)

// Scrubber-shaped audio player on the shared Slider. A hidden native
// <audio preload="metadata"> does the playing, so range requests stay in drive-media.js.
export default function PreviewAudio({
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
  const audioRef = useRef<HTMLAudioElement>(null)
  const lastVolume = useRef(1)
  const scrubbing = useRef(false)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [scrub, setScrub] = useState<number | null>(null)
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)

  const toggle = () => {
    const el = audioRef.current
    if (!el) return
    if (el.paused || el.ended) {
      if (el.ended) el.currentTime = 0
      void el.play().catch(() => setPlaying(false))
    } else el.pause()
  }
  const toggleMute = () => {
    const el = audioRef.current
    if (!el) return
    if (el.muted || el.volume === 0) {
      el.muted = false
      if (el.volume === 0) el.volume = lastVolume.current
    } else el.muted = true
  }
  const isMuted = muted || volume === 0
  const shown = scrub ?? time
  const seekMax = duration > 0 ? duration : 1
  return (
    <div
      data-media-player
      role="group"
      aria-label={label}
      className="flex w-full max-w-2xl min-w-0 flex-wrap items-center gap-3 px-4 sm:flex-nowrap"
    >
      {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- User files ship no caption track. */}
      <audio
        ref={audioRef}
        className="hidden"
        src={src}
        preload="metadata"
        onLoadedMetadata={(event) => {
          const el = event.currentTarget
          const length = usable(el.duration)
          setDuration(length)
          setTime(length ? Math.min(el.currentTime || 0, length) : el.currentTime || 0)
          loaded()
        }}
        onDurationChange={(event) => setDuration(usable(event.currentTarget.duration))}
        onTimeUpdate={(event) => {
          if (scrub === null) setTime(event.currentTarget.currentTime || 0)
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={(event) => {
          setPlaying(false)
          setTime(event.currentTarget.currentTime || 0)
        }}
        onVolumeChange={(event) => {
          const el = event.currentTarget
          setVolume(el.volume)
          setMuted(el.muted)
        }}
        onError={fail}
      />
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={playing ? 'Pause' : 'Play'}
        onClick={toggle}
      >
        {playing ? <IconPlayerPause aria-hidden /> : <IconPlayerPlay aria-hidden />}
      </Button>
      <span className="text-muted-foreground min-w-10 text-right text-xs tabular-nums">
        {formatClock(shown)}
      </span>
      <Slider
        className="min-w-0 flex-1 [&>:first-child]:bg-foreground/20"
        value={[duration ? Math.min(shown, duration) : 0]}
        max={seekMax}
        step={duration < 20 ? 0.1 : 1}
        disabled={!duration}
        onPointerDown={() => (scrubbing.current = true)}
        onLostPointerCapture={() => {
          scrubbing.current = false
          setScrub(null)
        }}
        // Render now: Radix commits the last rendered value, not the last moved one.
        onValueChange={(value) => scrubbing.current && flushSync(() => setScrub(value[0] ?? null))}
        onValueCommit={(value) => {
          scrubbing.current = false
          const el = audioRef.current
          const next = value[0]
          if (el && next !== undefined) {
            el.currentTime = next
            setTime(next)
          }
          setScrub(null)
        }}
      >
        <SliderThumb
          aria-label="Playback position"
          aria-valuetext={formatClock(shown)}
          className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        />
      </Slider>
      <span className="text-muted-foreground min-w-10 text-xs tabular-nums">
        {formatClock(duration)}
      </span>
      <div className="flex w-full shrink-0 items-center justify-center gap-1.5 sm:w-auto">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={isMuted ? 'Unmute' : 'Mute'}
          onClick={toggleMute}
        >
          {isMuted ? <IconVolumeOff aria-hidden /> : <IconVolume aria-hidden />}
        </Button>
        <Slider
          className="w-16 shrink-0 sm:w-24 [&>:first-child]:bg-foreground/20"
          value={[isMuted ? 0 : volume]}
          max={1}
          step={0.05}
          onValueChange={(value) => {
            const el = audioRef.current
            const next = value[0] ?? 0
            if (!el) return
            el.volume = next
            if (next > 0) el.muted = false
            // Read back: iOS ignores volume changes from a page.
            setVolume(el.volume)
            setMuted(el.muted)
          }}
          onValueCommit={([next]) => {
            if (next) lastVolume.current = next
          }}
        >
          <SliderThumb
            aria-label="Volume"
            aria-valuetext={`${Math.round((isMuted ? 0 : volume) * 100)}%`}
            className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          />
        </Slider>
      </div>
    </div>
  )
}
