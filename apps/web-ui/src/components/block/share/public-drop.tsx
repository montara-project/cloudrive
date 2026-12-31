import { formatBytes } from '@cloudrive/shared/lib'
import { Button, LoadingRows, Progress } from '@cloudrive/shared/ui'
import { IconCloudUpload } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useMemo, useRef, useState } from 'react'

import { dropApi, validToken } from '@/lib/api/services/public-access'

import { canRetryDrop, useDropQueue, type DropItem } from './drop-queue'
import { publicButton, PublicShell } from './public-shell'

const labels: Record<DropItem['state'], string> = {
  waiting: 'Waiting',
  uploading: 'Uploading',
  completed: 'Uploaded',
  failed: 'Failed',
  canceled: 'Canceled',
}

export function PublicDrop({ token }: { token: string }) {
  const api = useMemo(() => dropApi(token), [token])
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const query = useQuery({
    queryKey: ['drop-link', token],
    queryFn: api.info,
    enabled: validToken(token),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  const info = query.data
  const { items, active, add, cancel, retry } = useDropQueue(api, info)

  if (!validToken(token) || (isAxiosError(query.error) && query.error.response?.status === 404))
    return <PublicShell title="Upload files">This link is unavailable or has expired.</PublicShell>
  if (!info)
    return (
      <PublicShell title="Upload files">
        {query.isError ? (
          <>
            <p role="alert">Could not open this link. Check your connection.</p>
            <Button className={publicButton} onClick={() => void query.refetch()}>
              Try again
            </Button>
          </>
        ) : (
          <LoadingRows count={2} label="Loading upload link…" />
        )}
      </PublicShell>
    )

  const full = info.remaining_files === 0 && !items.length
  return (
    <PublicShell title={info.name}>
      <p className="text-[15px] font-semibold text-muted-foreground">
        Other people with this link cannot see the files you upload.
      </p>
      {full ? (
        <p>This link has received all the files it accepts.</p>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            add([...e.dataTransfer.files])
          }}
          className={
            'flex flex-col items-center gap-3 rounded-xl border-2 border-dashed p-5 text-center ' +
            (over ? 'border-[#0078D4] bg-primary/5' : '')
          }
        >
          <IconCloudUpload className="size-8 text-[#0078D4]" aria-hidden />
          <Button className={publicButton} onClick={() => input.current?.click()}>
            Choose files
          </Button>
          <p className="text-sm text-muted-foreground">
            Up to {info.remaining_files} {info.remaining_files === 1 ? 'file' : 'files'},{' '}
            {formatBytes(info.max_file_size)} each.
            {info.allowed_types.length > 0 && ` Accepted: ${info.allowed_types.join(', ')}.`} Open
            until {new Date(info.expires_at).toLocaleString()}.
          </p>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            aria-label="Files to upload"
            accept={info.allowed_types.join(',') || undefined}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              add(files)
            }}
          />
        </div>
      )}
      {items.length > 0 && (
        <ul aria-label="Your files" className="divide-y rounded-xl border text-sm">
          {items.map((item) => (
            <li key={item.id} className="space-y-1.5 px-3 py-2">
              <div className="flex min-h-8 items-center gap-2">
                <span className="min-w-0 flex-1 font-bold wrap-anywhere">{item.file.name}</span>
                <span className="shrink-0 text-muted-foreground">{labels[item.state]}</span>
                {(item.state === 'waiting' || item.state === 'uploading') && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="max-md:h-11"
                    aria-label={`Cancel ${item.file.name}`}
                    onClick={() => cancel(item)}
                  >
                    Cancel
                  </Button>
                )}
                {canRetryDrop(item) && item.file.size <= info.max_file_size && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="max-md:h-11"
                    aria-label={`Retry ${item.file.name}`}
                    onClick={() => retry(item)}
                  >
                    Retry
                  </Button>
                )}
              </div>
              {item.state === 'uploading' && (
                <Progress aria-label={`Upload of ${item.file.name}`} value={item.progress} />
              )}
              {item.error && (
                <p role="alert" className="text-muted-foreground">
                  {item.error}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {items.length > 0 && !active && (
        <p role="status">
          {items.filter((item) => item.state === 'completed').length} of {items.length} uploaded.
        </p>
      )}
    </PublicShell>
  )
}
