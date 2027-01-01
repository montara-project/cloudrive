import { cn } from '@cloudrive/shared/lib'
import { Button, Switch } from '@cloudrive/shared/ui'
import { useId } from 'react'

import { type UploadMode, uploadModes, type UploadSettings } from './pool-upload-settings'

/** How many files upload at once, and whether the screen stays on meanwhile. */
export function PoolUploadControls({ settings }: { settings: UploadSettings }) {
  const id = useId()
  const { mode, setMode, awake, setAwake } = settings
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 text-[13px]">
      <div role="group" aria-label="Upload speed" className="flex rounded-lg bg-muted p-[2px]">
        {(Object.keys(uploadModes) as UploadMode[]).map((key) => {
          const { label, files } = uploadModes[key]
          const hint = files === 1 ? '1 file at a time' : `${files} files at a time`
          return (
            <Button
              key={key}
              variant="ghost"
              className={cn(
                'h-7 px-2.5 text-[13px] font-bold max-md:h-11',
                mode === key && 'bg-background text-primary shadow-sm'
              )}
              aria-label={`${label}, ${hint}`}
              aria-pressed={mode === key}
              title={hint}
              onClick={() => setMode(key)}
            >
              {label}
            </Button>
          )
        })}
      </div>
      {awake !== undefined && (
        <div className="flex items-center gap-2">
          <Switch id={id} size="sm" checked={awake} onCheckedChange={setAwake} />
          <label htmlFor={id} className="flex cursor-pointer items-center max-md:min-h-11">
            Keep screen awake
          </label>
        </div>
      )}
    </div>
  )
}
