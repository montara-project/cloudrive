import { LoadingRows, Sheet, SheetTrigger, useSidebar } from '@cloudrive/shared/ui'
import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { useQueryState } from 'nuqs'
import { useState } from 'react'

import { AccountIdentity } from '@/components/layout/account-identity'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { AccountSync } from '../indexing-status'
import { useAccountLinks } from '../use-account-links'
import AccountTree from './account-tree'
import {
  mobileAccounts,
  preferenceKey,
  quickAccounts,
  readPreferences,
  type Preferences,
} from './mobile-account-data'
import MobileAccountSheet from './mobile-account-sheet'

export default function MobileAccounts({ drive }: { drive: boolean }) {
  const { orgId, wsId, isLoading } = useWorkspaceContext()
  const { data: session } = useSession()
  const key = preferenceKey(session?.user.id || '', orgId, wsId)
  return (
    <section className="mx-3 border-y pb-3">
      <div className="flex flex-wrap items-center justify-between px-2">
        <h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          Accounts
        </h2>
        <Link
          to="/storage"
          search={{ org: orgId, ws: wsId }}
          className="flex items-center text-sm font-semibold text-primary"
        >
          Manage
        </Link>
      </div>
      {isLoading ? (
        <LoadingRows label="Loading accounts…" count={3} />
      ) : (
        <Accounts key={key} storageKey={key} drive={drive} org={orgId} ws={wsId} />
      )}
    </section>
  )
}

function Accounts({
  storageKey,
  drive,
  org,
  ws,
}: {
  storageKey: string
  drive: boolean
  org: string
  ws: string
}) {
  const { links, failed, loading } = useAccountLinks(ws)
  const [prefs, setPrefs] = useState(() => readPreferences(storageKey))
  const [account] = useQueryState('account')
  const [prefix] = useQueryState('prefix')
  const { setOpenMobile } = useSidebar()
  const selected = drive ? account || '' : ''
  const path = prefix?.split('/').filter(Boolean).join('/')
  const accounts = mobileAccounts(links)
  function save(next: Preferences) {
    setPrefs(next)
    try {
      if (storageKey) localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      // Retain preferences in this drawer if storage is unavailable.
    }
  }
  function visit(id: string) {
    save({ ...prefs, recent: [id, ...prefs.recent.filter((item) => item !== id)].slice(0, 3) })
    setOpenMobile(false)
  }
  if (loading) return <LoadingRows label="Loading accounts…" count={3} />
  if (failed) return <p role="alert">Could not load storage accounts.</p>
  if (!accounts.length)
    return (
      <Link to="/storage" search={{ org, ws }} className="flex items-center px-2 text-primary">
        Connect a storage account
      </Link>
    )
  return (
    <>
      <ul>
        {quickAccounts(accounts, selected, prefs).map((a) =>
          drive && !a.inactive ? (
            <AccountTree
              key={a.id}
              name={a.name}
              provider={a.provider}
              brand={a.brand}
              slug={a.slug}
              org={org}
              ws={ws}
              account={a.id}
              current={selected === a.id ? (path ? path + '/' : '') : null}
              prefix=""
              depth={0}
              onVisit={() => visit(a.id)}
            />
          ) : (
            <li key={a.id} className="flex items-center">
              <Link
                to={a.inactive ? '/storage' : '/drive'}
                search={a.inactive ? { org, ws } : { org, ws, account: a.id }}
                onClick={() => {
                  if (!a.inactive) visit(a.id)
                }}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-3 text-base font-medium hover:bg-muted"
              >
                <AccountIdentity
                  name={a.name}
                  brand={a.brand}
                  slug={a.slug}
                  provider={a.provider}
                />
                {a.inactive && <span>Inactive</span>}
              </Link>
              {!a.inactive && <AccountSync org={org} ws={ws} account={a.id} name={a.name} />}
            </li>
          )
        )}
      </ul>
      <Sheet>
        <SheetTrigger className="mt-2 flex w-full wrap-anywhere items-center justify-between rounded-lg border border-input px-4 text-base font-medium hover:bg-muted">
          All accounts ({accounts.length}) <ChevronRight className="size-5" />
        </SheetTrigger>
        <MobileAccountSheet
          accounts={accounts}
          selected={selected}
          org={org}
          ws={ws}
          visit={visit}
          pinned={prefs.pinned}
          toggle={(id) =>
            save({
              ...prefs,
              pinned: prefs.pinned.includes(id)
                ? prefs.pinned.filter((p) => p !== id)
                : [id, ...prefs.pinned],
            })
          }
        />
      </Sheet>
    </>
  )
}
