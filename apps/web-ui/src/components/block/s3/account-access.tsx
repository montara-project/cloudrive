import { Button } from '@cloudrive/shared/ui'
import { Link } from '@tanstack/react-router'

import type { Models } from '@/lib/api/models'

import { ProviderLogo } from '../manager/manager-account'
import { rootScope, type Accounts } from './bucket-model'

type Account = Accounts['links'][number]
type Props = {
  accounts: Account[]
  rows: Models.S3Bucket[]
  canManage: boolean
  enable: (account: Account) => void
  disable: (bucket: Models.S3Bucket) => void
}

/** Every connected account, and whether S3 clients can reach all of it. */
export default function AccountAccess({ accounts, rows, canManage, enable, disable }: Props) {
  return (
    <section>
      <h2 className="text-xl font-extrabold">Connected accounts</h2>
      <p className="mt-1 mb-4 text-muted-foreground">
        Enable S3 on an account to use it as a bucket in aws-cli, rclone and other S3 clients.
      </p>
      <ul className="divide-y overflow-hidden rounded-[14px] border">
        {accounts.map((account) => {
          const mapped = rows.filter((row) => row.storage_account_id === account.id)
          const bucket = mapped.find((row) => !rootScope(row.root_prefix))
          const folders = new Set(mapped.map((row) => rootScope(row.root_prefix)).filter(Boolean))
            .size
          const active = account.status === 'active'
          return (
            <li
              key={account.id}
              className="flex min-h-[46px] items-center gap-3 px-4 py-2 hover:bg-muted/50"
            >
              <ProviderLogo slug={account.slug ?? ''} />
              <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3">
                <div className="min-w-0">
                  <p className="font-bold">{account.label}</p>
                  <p className="text-[13px] text-muted-foreground">{account.providerName}</p>
                </div>
                <p className="text-sm text-muted-foreground">
                  {bucket ? (
                    <>
                      {active ? 'S3 on' : 'S3 paused'} ·{' '}
                      <code className="font-geist-mono text-foreground">{bucket.name}</code>
                    </>
                  ) : mapped.length ? (
                    `S3 ${active ? 'on' : 'paused'} for ${folders} ${folders === 1 ? 'folder' : 'folders'}`
                  ) : (
                    'S3 off'
                  )}
                </p>
              </div>
              {!active && (
                <Button asChild variant="ghost" className="max-md:h-11">
                  <Link to="/storage" aria-label={`Reconnect ${account.label}`}>
                    Reconnect
                  </Link>
                </Button>
              )}
              {canManage && bucket && (
                <Button
                  variant="ghost"
                  className="max-md:h-11"
                  aria-label={
                    mapped.length > 1
                      ? `Remove bucket ${bucket.name}`
                      : `Disable S3 for ${account.label}`
                  }
                  onClick={() => disable(bucket)}
                >
                  {mapped.length > 1 ? 'Remove bucket' : 'Disable'}
                </Button>
              )}
              {canManage && !bucket && active && (
                <Button
                  variant="outline"
                  className="rounded-full font-bold text-primary shadow-none max-md:h-11"
                  aria-label={
                    mapped.length
                      ? `Add bucket for ${account.label}`
                      : `Enable S3 for ${account.label}`
                  }
                  onClick={() => enable(account)}
                >
                  {mapped.length ? 'Add bucket' : 'Enable S3'}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
