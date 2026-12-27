import { useState, type ReactNode } from 'react'

import type { useGoogleAccounts } from './google-accounts'

// Each mounted section starts a remote Drive listing. Keep the rest accessible on demand.
export function GoogleAccountPage({
  google,
  children,
}: {
  google: ReturnType<typeof useGoogleAccounts>
  children: (account: ReturnType<typeof useGoogleAccounts>['accounts'][number]) => ReactNode
}) {
  const [index, setIndex] = useState(0)
  const size = 8
  const accounts = google.accounts
  const page = Math.min(index, Math.max(0, Math.ceil(accounts.length / size) - 1))
  return (
    <>
      {accounts.length > size && (
        <label className="flex flex-wrap items-center gap-2 text-sm">
          Google accounts
          <select
            className="max-w-full rounded-md border border-input bg-background p-2 text-base md:text-sm"
            value={page}
            onChange={(e) => setIndex(Number(e.target.value))}
          >
            {Array.from({ length: Math.ceil(accounts.length / size) }, (_, i) => (
              <option key={i} value={i}>
                {i * size + 1}–{Math.min((i + 1) * size, accounts.length)} of {accounts.length}
              </option>
            ))}
          </select>
        </label>
      )}
      {accounts.slice(page * size, (page + 1) * size).map(children)}
    </>
  )
}
