import { hrefToLocation } from '@cloudrive/shared/lib'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  useSidebar,
} from '@cloudrive/shared/ui'
import { IconBucket, IconCloud, IconSearch } from '@tabler/icons-react'
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { Search704 } from '@/components/block/drive/tools704-search'
import { useChanges704 } from '@/components/block/drive/tools704-sync'
import { s3Guides } from '@/components/block/storage/s3-guides'
import { AccountIdentity } from '@/components/layout/account-identity'
import { SIDEBAR_MENU } from '@/data/sidebar-menu'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { useAccountLinks } from './use-account-links'

const NAV_ITEMS = [
  ...SIDEBAR_MENU.navDrive,
  { title: 'Manage storage', url: '/storage', icon: IconCloud },
  { title: 'S3 Gateway', url: '/settings?tab=s3', icon: IconBucket },
  ...SIDEBAR_MENU.navSetting,
]

export function SearchButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-sidebar-border bg-background px-3 text-sm text-muted-foreground transition-colors hover:bg-accent/60"
    >
      <IconSearch className="size-4 shrink-0" />
      <span className="flex-1 truncate text-left">Search</span>
      <kbd className="hidden rounded-md bg-muted px-1.5 py-0.5 font-sans text-xs font-semibold text-foreground sm:inline-block">
        ⌘ K
      </kbd>
    </button>
  )
}

// Keep keyboard navigation mounted even when the sidebar is collapsed or the mobile sheet is closed.
export default function GlobalSearch({
  open,
  setOpen,
}: {
  open: boolean
  setOpen: (value: boolean) => void
}) {
  const navigate = useNavigate()
  const { wsId, orgId } = useWorkspaceContext()

  const { links: accounts } = useAccountLinks(wsId)
  const google = accounts
    .filter((a) => a.slug === 'google_drive' && a.href.startsWith('/drive?'))
    .map((a) => ({ id: a.id, name: a.label }))
  useChanges704(
    wsId,
    google.map((a) => a.id)
  )
  const [advanced, setAdvanced] = useState<string>()
  const { setOpenMobile } = useSidebar()
  const [input, setInput] = useState('')
  const term = input.trim()

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        setInput('')
        setOpenMobile(false)
        setOpen(!open)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, setOpen, setOpenMobile])

  const go = (url: string) => {
    setInput('')
    setOpen(false)
    setOpenMobile(false)
    const { to, search } = hrefToLocation(url)
    if (orgId) search.org = orgId
    if (wsId) search.ws = wsId
    void navigate({ to, search })
  }

  return (
    <>
      <CommandDialog
        open={open}
        onOpenChange={(value) => {
          setInput('')
          setOpen(value)
        }}
      >
        <CommandInput
          value={input}
          onValueChange={setInput}
          maxLength={200}
          placeholder="Search files, pages and accounts…"
        />
        <CommandList>
          <CommandEmpty>No results found.</CommandEmpty>

          {wsId && Array.from(term).length >= 2 && (
            <CommandGroup heading="Files">
              <CommandItem
                key={term}
                value={`Search files for “${input}”`}
                onSelect={() => go(`/drive?q=${encodeURIComponent(term)}`)}
              >
                <IconSearch />
                <span className="truncate">Search files for “{term}”</span>
              </CommandItem>
            </CommandGroup>
          )}
          {!!wsId && google.length > 0 && (
            <CommandGroup heading="Google Drive">
              <CommandItem
                value={'Advanced Google Drive search ' + term}
                onSelect={() => {
                  setAdvanced(term)
                  setOpen(false)
                  setInput('')
                  setOpenMobile(false)
                }}
              >
                <IconSearch />
                Advanced Google Drive search
              </CommandItem>
            </CommandGroup>
          )}
          <CommandGroup heading="Navigation">
            {NAV_ITEMS.map((item) => (
              <CommandItem key={item.title} value={item.title} onSelect={() => go(item.url)}>
                {item.icon && <item.icon />}
                <span>{item.title}</span>
              </CommandItem>
            ))}
          </CommandGroup>

          {wsId && accounts.length > 0 && (
            <CommandGroup heading="Storage accounts">
              {accounts.map((account) => (
                <CommandItem
                  key={account.id}
                  value={`${s3Guides.get(account.brand ?? '')?.name ?? ''} ${account.providerName ?? ''} ${account.slug ?? ''} ${account.display_name} ${account.label} ${account.account_email ?? ''} ${account.id}`}
                  onSelect={() => go(account.href)}
                >
                  <AccountIdentity
                    name={account.label}
                    brand={account.brand}
                    slug={account.slug}
                    provider={account.providerName}
                  />
                  {account.account_email && !account.label.includes(account.account_email) && (
                    <span className="truncate text-xs text-muted-foreground">
                      {account.account_email}
                    </span>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </CommandDialog>
      {advanced !== undefined && google.length > 0 && (
        <Search704
          key={wsId}
          accounts={google}
          initial=""
          term={advanced}
          close={() => setAdvanced(undefined)}
        />
      )}
    </>
  )
}
