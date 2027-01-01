import { Button, Slider, SliderThumb } from '@cloudrive/shared/ui'
import {
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconPlayerSkipBack,
  IconRepeat,
  IconVolume,
  IconVolumeOff,
} from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

import {
  computePeaks,
  PEAK_COLUMNS,
  waveAllowed,
  WAVE_SAMPLE_RATE,
  WaveTooLargeError,
} from './preview-audio-peaks'
import PreviewAudioWave, { type Wave, type WaveStatus } from './preview-audio-wave'
import { formatClock } from './preview-format'

const usable = (seconds: number) => (Number.isFinite(seconds) && seconds > 0 ? seconds : 0)
const thumbRing =
  'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background'

// Same frame as the video player. A hidden native <audio> does the playing on
// the signed URL; the wave loads separately afterwards.
export default function PreviewAudio({
  src,
  label,
  loaded,
  fail,
  loadWave,
  fileSize,
}: {
  src: string
  label: string
  loaded: () => void
  fail: () => void
  loadWave: (signal: AbortSignal) => Promise<ArrayBuffer>
  fileSize?: number | null
}) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const lastVolume = useRef(1)
  const scrubbing = useRef(false)
  const waveAbort = useRef<AbortController | null>(null)
  const [playing, setPlaying] = useState(false)
  const [loop, setLoop] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [scrub, setScrub] = useState<number | null>(null)
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)
  const [wave, setWave] = useState<Wave | null>(null)
  const [waveStatus, setWaveStatus] = useState<WaveStatus>('loading')

  useEffect(() => () => waveAbort.current?.abort(), [])

  const startWave = (length: number) => {
    waveAbort.current?.abort()
    if (!waveAllowed(fileSize, length)) {
      setWave(null)
      setWaveStatus('large')
      return
    }
    const controller = new AbortController()
    waveAbort.current = controller
    setWave(null)
    setWaveStatus('loading')
    void (async () => {
      try {
        const bytes = await loadWave(controller.signal)
        if (controller.signal.aborted) return
        // 22 kHz is plenty to draw peaks; the decoded buffer is dropped after.
        const buffer = await new OfflineAudioContext(1, 1, WAVE_SAMPLE_RATE).decodeAudioData(bytes)
        if (controller.signal.aborted) return
        if (!waveAllowed(fileSize, buffer.duration)) {
          setWaveStatus('large')
          return
        }
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) =>
          buffer.getChannelData(index)
        )
        setWave({ peaks: computePeaks(channels, PEAK_COLUMNS), seconds: buffer.duration })
        setWaveStatus('ready')
      } catch (error) {
        if (controller.signal.aborted) return
        setWaveStatus(error instanceof WaveTooLargeError ? 'large' : 'unavailable')
      }
    })()
  }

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
  const backToStart = () => {
    const el = audioRef.current
    if (!el) return
    el.currentTime = 0
    setTime(0)
  }
  const toggleLoop = () => {
    const el = audioRef.current
    if (!el) return
    el.loop = !el.loop
    setLoop(el.loop)
  }
  // One scrub path for the slider and the wave: render the drag position
  // now, and seek the element once, on release.
  const moveScrub = (value: number) => {
    if (scrubbing.current) flushSync(() => setScrub(value))
  }
  const commitScrub = (value: number) => {
    scrubbing.current = false
    const el = audioRef.current
    if (el && Number.isFinite(value)) {
      const next = duration > 0 ? Math.min(Math.max(value, 0), duration) : value
      el.currentTime = next
      setTime(next)
    }
    setScrub(null)
  }
  const cancelScrub = () => {
    scrubbing.current = false
    setScrub(null)
  }

  const isMuted = muted || volume === 0
  const shown = scrub ?? time
  const seekMax = duration > 0 ? duration : 1
  return (
    <div
      data-media-player
      role="group"
      aria-label={label}
      className="bg-card flex h-full max-h-[720px] w-full max-w-[1280px] min-w-0 flex-col overflow-hidden rounded-xl border"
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
          // A renewed URL reloads the same file, so keep a wave already drawn.
          if (!wave) startWave(length)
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
      <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b px-3 py-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Back to start"
          disabled={!duration}
          onClick={backToStart}
        >
          <IconPlayerSkipBack aria-hidden />
        </Button>
        <Button
          type="button"
          variant="primary"
          size="icon"
          aria-label={playing ? 'Pause' : 'Play'}
          onClick={toggle}
        >
          {playing ? <IconPlayerPauseFilled aria-hidden /> : <IconPlayerPlayFilled aria-hidden />}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Loop"
          aria-pressed={loop}
          className={
            loop ? 'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary' : ''
          }
          onClick={toggleLoop}
        >
          <IconRepeat aria-hidden />
        </Button>
        <Slider
          className="min-w-24 flex-1 [&>:first-child]:bg-foreground/20"
          value={[duration ? Math.min(shown, duration) : 0]}
          max={seekMax}
          step={duration < 20 ? 0.1 : 1}
          disabled={!duration}
          onPointerDown={() => (scrubbing.current = true)}
          onLostPointerCapture={cancelScrub}
          // Render now: Radix commits the last rendered value, not the last moved one.
          onValueChange={(value) => {
            const next = value[0]
            if (next !== undefined) moveScrub(next)
          }}
          onValueCommit={(value) => {
            const next = value[0]
            if (next !== undefined) commitScrub(next)
            else cancelScrub()
          }}
        >
          <SliderThumb
            aria-label="Playback position"
            aria-valuetext={formatClock(shown)}
            className={thumbRing}
          />
        </Slider>
        <div className="flex w-full shrink-0 items-center gap-1.5 sm:w-auto">
          <span className="text-muted-foreground mr-auto text-xs whitespace-nowrap tabular-nums">
            {formatClock(shown)} / {formatClock(duration)}
          </span>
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
            className="w-16 shrink-0 [&>:first-child]:bg-foreground/20 sm:w-24"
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
            onValueCommit={() => {
              if (audioRef.current?.volume) lastVolume.current = audioRef.current.volume
            }}
          >
            <SliderThumb
              aria-label="Volume"
              aria-valuetext={`${Math.round((isMuted ? 0 : volume) * 100)}%`}
              className={thumbRing}
            />
          </Slider>
        </div>
      </div>
      <PreviewAudioWave
        wave={wave}
        duration={duration}
        playing={playing}
        time={shown}
        status={waveStatus}
        getTime={() => scrub ?? audioRef.current?.currentTime ?? 0}
        onScrubStart={() => (scrubbing.current = true)}
        onScrubMove={moveScrub}
        onScrubEnd={commitScrub}
        onScrubCancel={cancelScrub}
      />
    </div>
  )
}
