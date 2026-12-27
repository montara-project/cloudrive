import { StatusBadge } from '@cloudrive/shared/block'
import { Card, CardContent } from '@cloudrive/shared/ui'
import { IconCloud } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'

import { queries } from '@/lib/api/queries'

export default function ProviderContent() {
  const providers = useQuery(queries.providers.list())

  return (
    <section className="rounded-lg border bg-card">
      <div className="p-4">
        {providers.isLoading ? (
          <div className="py-10 text-center">
            <span className="inline-block size-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : (providers.data?.data ?? []).length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            No providers registered yet.
          </p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-4">
            {(providers.data?.data ?? []).map((p) => (
              <Card key={p.id}>
                <CardContent className="flex flex-wrap items-start justify-between wrap-anywhere px-2 sm:px-6 gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <IconCloud className="size-5" />
                    </div>
                    <div>
                      <p className="font-medium">{p.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {p.protocol} · {p.auth_type}
                      </p>
                    </div>
                  </div>
                  <StatusBadge value={p.is_active ? 'active' : 'revoked'} />
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
