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

import { SIDEBAR_MENU } from '@/data/sidebar-menu'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { useAccountLinks } from './use-account-links'

const NAV_ITEMS = [
  ...SIDEBAR_MENU.navDrive,
  { title: 'Manage storage', url: '/storage', icon: IconCloud },
  { title: 'S3 Gateway', url: '/settings?tab=s3', icon: IconBucket },
  ...SIDEBAR_MENU.navSetting,
]

/**
 * GlobalSearch is the sidebar search pill. It opens a
 * command palette with the app's destinations plus the active workspace's
 * connected storage accounts. ⌘K / Ctrl+K toggles it from anywhere.
 */
export default function GlobalSearch() {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const { wsId, orgId } = useWorkspaceContext()

  const { links: accounts } = useAccountLinks(wsId)
  const { setOpenMobile } = useSidebar()
  const [input, setInput] = useState('')
  const term = input.trim()

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        setInput('')
        setOpen((value) => !value)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  const go = (url: string) => {
    setOpen(false)
    setOpenMobile(false)
    const { to, search } = hrefToLocation(url)
    if (orgId) search.org = orgId
    if (wsId) search.ws = wsId
    void navigate({ to, search })
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setInput('')
          setOpen(true)
        }}
        className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-sidebar-border bg-background px-3 text-sm text-muted-foreground transition-colors hover:bg-accent/60"
      >
        <IconSearch className="size-4 shrink-0" />
        <span className="flex-1 truncate text-left">Search</span>
        <kbd className="hidden rounded-md bg-muted px-1.5 py-0.5 font-sans text-[10px] font-semibold text-foreground sm:inline-block">
          ⌘ K
        </kbd>
      </button>

      <CommandDialog open={open} onOpenChange={setOpen}>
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
                  value={`${account.display_name} ${account.account_email ?? ''} ${account.id}`}
                  onSelect={() => go(account.href)}
                >
                  <IconCloud />
                  <span className="truncate">{account.display_name}</span>
                  {account.account_email && (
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
    </>
  )
}
