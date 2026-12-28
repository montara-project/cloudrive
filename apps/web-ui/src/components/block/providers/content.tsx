import { StatusBadge } from '@cloudrive/shared/block'
import { LoadingRows } from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'

import { AccountIcon } from '@/components/layout/account-identity'
import { queries } from '@/lib/api/queries'

export default function ProviderContent() {
  const providers = useQuery(queries.providers.list())

  return (
    <section className="rounded-lg border bg-card">
      <>
        {providers.isLoading ? (
          <div className="py-10 text-center">
            <LoadingRows label="Loading providers…" count={3} />
          </div>
        ) : (providers.data?.data ?? []).length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            No providers registered yet.
          </p>
        ) : (
          <ul className="divide-y">
            {(providers.data?.data ?? []).map((p) => (
              <li
                key={p.id}
                className="core-list-row flex flex-wrap items-center gap-x-3 gap-y-1 px-3 text-sm"
              >
                <AccountIcon slug={p.slug} provider={p.name} />
                <div className="flex min-w-0 flex-1 basis-32 flex-wrap items-center gap-x-4 wrap-anywhere">
                  <span className="font-medium sm:w-56">{p.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {p.protocol} · {p.auth_type}
                  </span>
                </div>
                <StatusBadge value={p.is_active ? 'active' : 'revoked'} />
              </li>
            ))}
          </ul>
        )}
      </>
    </section>
  )
}
