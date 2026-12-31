import { formatBytes } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { uploadAction, UploadToast } from '../drive/upload-toast'
import { usePoolUploads } from './pool-upload-context'

const SHOWN = 20

/** Uploads a page reload interrupted. The browser needs the files chosen again. */
export function PoolRecovery() {
  const { recovery } = usePoolUploads()
  const input = useRef<HTMLInputElement>(null)
  const [collapsed, setCollapsed] = useState(true)
  if (!recovery) return null
  const { rows, resume, clear } = recovery
  const choose = async (files: File[]) => {
    const unmatched = files.length ? await resume(files) : 0
    if (unmatched)
      toast.warning(
        `Skipped ${unmatched} ${unmatched === 1 ? 'file' : 'files'} not on the interrupted list.`
      )
  }
  return (
    <UploadToast
      title={`${rows.length} interrupted ${rows.length === 1 ? 'upload' : 'uploads'}`}
      total={rows.length}
      done={0}
      issues={rows.length}
      finished={false}
      collapsed={collapsed}
      onToggle={() => setCollapsed(!collapsed)}
      onClose={clear}
      summary={
        <div className="border-t px-4 py-2 text-[13px] text-muted-foreground">
          <p>From your previous session. Choose the same files again to resume.</p>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            aria-label="Files to resume"
            onChange={(e) => {
              void choose([...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <Button variant="outline" className={uploadAction} onClick={clear}>
              Clear
            </Button>
            <Button
              variant="outline"
              className={uploadAction}
              onClick={() => input.current?.click()}
            >
              Choose files
            </Button>
          </div>
        </div>
      }
    >
      {rows.slice(0, SHOWN).map((row) => (
        <li key={row.id} className="px-4 py-2 wrap-anywhere">
          <p className="font-bold">{row.fileName}</p>
          <p className="text-[13px] text-muted-foreground tabular-nums">
            {row.place} · {formatBytes(row.offset)} of {formatBytes(row.fileSize)} sent
          </p>
        </li>
      ))}
      {rows.length > SHOWN && (
        <li className="px-4 py-2 text-[13px] text-muted-foreground">
          And {rows.length - SHOWN} more
        </li>
      )}
    </UploadToast>
  )
}
