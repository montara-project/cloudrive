import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@cloudrive/shared/ui'
import { useId, useState, type ReactNode } from 'react'

import type { useGoogleAccounts } from './google-accounts'

// Each mounted section starts a remote Drive listing. Keep the rest accessible on demand.
export function GoogleAccountPage({
  google,
  children,
}: {
  google: ReturnType<typeof useGoogleAccounts>
  children: (account: ReturnType<typeof useGoogleAccounts>['accounts'][number]) => ReactNode
}) {
  const pageId = useId()
  const [index, setIndex] = useState(0)
  const size = 8
  const accounts = google.accounts
  const page = Math.min(index, Math.max(0, Math.ceil(accounts.length / size) - 1))
  return (
    <>
      {accounts.length > size && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor={pageId}>Google accounts</label>
          <Select value={String(page)} onValueChange={(value) => setIndex(Number(value))}>
            <SelectTrigger id={pageId} className="w-auto max-w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: Math.ceil(accounts.length / size) }, (_, i) => (
                <SelectItem key={i} value={String(i)}>
                  {i * size + 1}–{Math.min((i + 1) * size, accounts.length)} of {accounts.length}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {accounts.slice(page * size, (page + 1) * size).map(children)}
    </>
  )
}
