import { axiosErrorMessage } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { IconScan } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import type { CleanupScan } from '@/lib/api/dtos/manager-cleanup'

import { cleanupKey } from '@/lib/api/queries/manager-cleanup'
import { managerCleanup } from '@/lib/api/services/manager-cleanup'

import { formatRelTime } from '../settings/s3-parts'
import { failures } from './overview-model'
import { count } from './parts'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export default function CleanupScanBar({
  wsId,
  accounts,
}: {
  wsId: string
  accounts: CleanupScan[]
}) {
  const client = useQueryClient()
  const control = useRef<AbortController>(null)
  const [live, setLive] = useState<CleanupScan[]>()
  const [error, setError] = useState('')
  // Leaving the page only pauses the scan: the server keeps its progress.
  useEffect(() => () => control.current?.abort(), [])

  const run = async (start: boolean) => {
    const current = new AbortController()
    control.current = current
    setError('')
    setLive(accounts)
    try {
      let result = await managerCleanup.scan(wsId, start, current.signal)
      while (!result.done && !current.signal.aborted) {
        setLive(result.accounts)
        await wait(1000)
        if (current.signal.aborted) break
        result = await managerCleanup.scan(wsId, false, current.signal)
      }
    } catch (failure) {
      if (!current.signal.aborted) setError(axiosErrorMessage(failure))
    }
    void client.invalidateQueries({ queryKey: cleanupKey(wsId) })
    if (control.current === current) setLive(undefined)
  }

  const shown = live ?? accounts
  const files = shown.reduce((sum, account) => sum + account.files, 0)
  const paused = !live && accounts.some((account) => account.state === 'scanning')
  const never = accounts.filter((account) => account.state === 'never').length
  const [oldest] = accounts.flatMap((account) => account.finished_at ?? []).sort()
  const failed = shown.filter((account) => account.failure)
  const partial = shown.filter((account) => account.partial && !account.failure)
  return (
    <section aria-label="File scan" className="space-y-2 text-right">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          {live ? (
            <BusyLabel>Scanning. {count(files, 'file')} found so far.</BusyLabel>
          ) : (
            <p className="sr-only">
              {!oldest
                ? 'Scan your accounts to find files to clean up.'
                : `${count(files, 'file')} scanned`}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {live
              ? 'Keep this page open. If you leave, you can continue later.'
              : [
                  oldest && `Last scan ${formatRelTime(oldest)}`,
                  never && oldest && `${count(never, 'account')} not scanned`,
                  paused && 'A scan is unfinished',
                ]
                  .filter(Boolean)
                  .join(' · ')}
          </p>
        </div>
        {live ? (
          <Button type="button" variant="outline" onClick={() => control.current?.abort()}>
            Pause
          </Button>
        ) : (
          <Button
            type="button"
            className="h-10 rounded-full bg-[#0078d4] px-5 font-extrabold text-white hover:bg-blue-700"
            disabled={!accounts.length}
            onClick={() => void run(!paused)}
          >
            <IconScan />
            {paused ? 'Continue scan' : 'Scan accounts'}
          </Button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {failed.map((account) => (
        <p key={account.account_id} role="alert" className="wrap-anywhere">
          {account.account_name}: {failures[account.failure]}
        </p>
      ))}
      {partial.length > 0 && (
        <p className="wrap-anywhere">
          Results may be incomplete for {partial.map((account) => account.account_name).join(', ')}.
        </p>
      )}
    </section>
  )
}
