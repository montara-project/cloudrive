import { mutationOptions } from '@tanstack/react-query'

import type { TransferInput, TransferStatus } from '../dtos/transfer702'

import { transferService } from '../services/transfer702'

export type TransferRow = {
  account: string
  input: TransferInput
  signal: AbortSignal
  update: (status: TransferStatus) => void
}

export const transfer702 = (ws: string) =>
  mutationOptions({
    retry: false,
    mutationFn: async (row: TransferRow) => {
      const service = transferService(ws, row.account)
      if (row.signal.aborted) return
      let status = (await service.start(row.input)).data.data
      row.update(status)
      let cancelled = false
      while (status.state === 'running') {
        if (row.signal.aborted && !cancelled) {
          status = (await service.cancel(status.job)).data.data
          cancelled = true
        } else {
          await new Promise<void>((resolve) => {
            function wake() {
              clearTimeout(timer)
              row.signal.removeEventListener('abort', wake)
              resolve()
            }
            const timer = setTimeout(wake, 650)
            if (!cancelled) row.signal.addEventListener('abort', wake, { once: true })
          })
          if (row.signal.aborted && !cancelled) continue
          status = (await service.status(status.job)).data.data
        }
        row.update(status)
      }
    },
  })
