import { cn } from '@cloudrive/shared/lib'
import { SheetClose, SheetContent, SheetTitle } from '@cloudrive/shared/ui'
import { Link } from '@tanstack/react-router'
import { Check, Search, Star, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { AccountIcon } from '@/components/layout/account-identity'

import type { MobileAccount } from './mobile-account-data'

import { AccountSync } from '../indexing-status'

type Props = {
  accounts: MobileAccount[]
  selected: string
  org: string
  ws: string
  pinned: string[]
  visit: (id: string) => void
  toggle: (id: string) => void
}

export default function MobileAccountSheet(props: Props) {
  return (
    <SheetContent
      side="bottom"
      showCloseButton={false}
      aria-describedby={undefined}
      className="scrollbar-seamless @container gap-0 overflow-y-auto rounded-t-2xl bg-background pl-[max(12px,env(safe-area-inset-left))] pr-[max(12px,env(safe-area-inset-right))] pb-[max(12px,env(safe-area-inset-bottom))] shadow-[0_0_0_100vmax_rgb(15_23_42/0.36)] data-[side=bottom]:h-[86dvh]"
    >
      <div className="mx-auto my-2 h-1.5 w-12 shrink-0 rounded-full bg-muted-foreground/30" />
      <div className="mb-2 flex shrink-0 items-center gap-[8px] pl-1">
        <SheetTitle className="min-w-0 text-xl @max-[15rem]:text-base font-bold wrap-anywhere">
          All accounts
        </SheetTitle>
        <span className="rounded-full bg-primary/10 px-[6px] py-0.5 text-sm font-medium">
          {props.accounts.length}
        </span>
        <SheetClose
          aria-label="Close accounts"
          className="ml-auto grid size-[44px] shrink-0 place-items-center"
        >
          <X className="size-5" />
        </SheetClose>
      </div>
      <AccountList {...props} />
    </SheetContent>
  )
}

function AccountList({ accounts, selected, org, ws, pinned, toggle, visit }: Props) {
  const [query, setQuery] = useState('')
  const [provider, setProvider] = useState('')
  const list = useRef<HTMLDivElement>(null)
  // Mobile browsers can shrink only the visual viewport under the keyboard.
  useEffect(() => {
    const viewport = window.visualViewport
    const sheet = list.current?.closest<HTMLElement>('[data-slot="sheet-content"]')
    if (!viewport || !sheet) return
    const resize = () => {
      sheet.style.maxHeight = viewport.height + 'px'
      sheet.style.bottom =
        Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) + 'px'
    }
    resize()
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', resize)
    return () => {
      viewport.removeEventListener('resize', resize)
      viewport.removeEventListener('scroll', resize)
    }
  }, [])
  const providers = new Map(accounts.map((a) => [a.provider, a]))
  const pins = new Set(pinned)
  const term = query.trim().toLowerCase()
  const matches = accounts.filter(
    (a) =>
      (!provider || a.provider === provider) &&
      (a.search.includes(term) || a.name.toLowerCase().includes(term))
  )
  const groups = [
    { title: 'Pinned', items: matches.filter((a) => pins.has(a.id)) },
    { title: 'More accounts', items: matches.filter((a) => !pins.has(a.id)) },
  ]
  return (
    <>
      <label className="mx-1 flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg border border-input bg-muted/40 px-3 focus-within:ring-2 focus-within:ring-ring">
        <Search className="size-5 text-muted-foreground" />
        <input
          type="search"
          aria-label="Find account"
          placeholder="Find account"
          autoComplete="off"
          className="min-w-0 flex-1 text-base outline-none placeholder:text-muted-foreground"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            list.current?.scrollTo(0, 0)
          }}
        />
      </label>
      <div
        className="scrollbar-seamless flex shrink-0 gap-2 overflow-auto px-1 py-2"
        aria-label="Filter by provider"
        role="group"
      >
        {['', ...providers.keys()].map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={name === provider}
            className="flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border border-input px-4 font-medium aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            onClick={() => {
              setProvider(name)
              list.current?.scrollTo(0, 0)
            }}
          >
            {name && (
              <AccountIcon
                slug={providers.get(name)?.slug}
                brand={providers.get(name)?.brand}
                provider={name}
              />
            )}
            {name || 'All'}
          </button>
        ))}
      </div>
      <div
        ref={list}
        className="scrollbar-seamless min-h-[100px] flex-1 overflow-y-auto overscroll-contain"
      >
        {!matches.length && (
          <p role="status" className="p-4 text-center text-muted-foreground">
            No matching accounts
          </p>
        )}
        {groups.map(
          ({ title, items }) =>
            items.length > 0 && (
              <section key={title}>
                <h3 className="px-2 py-3 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
                  {title}
                </h3>
                <ul className="divide-y">
                  {items.map((a) => {
                    const active = a.id === selected
                    const pin = pins.has(a.id)
                    return (
                      <li
                        key={a.id}
                        className={cn(
                          'flex items-center gap-1 px-1',
                          active && 'rounded-lg bg-primary/10'
                        )}
                      >
                        <Link
                          to={a.inactive ? '/storage' : '/drive'}
                          search={a.inactive ? { org, ws } : { org, ws, account: a.id }}
                          aria-current={active ? 'page' : undefined}
                          className="flex min-h-14 min-w-0 flex-1 items-center gap-[12px] rounded-lg py-2 pl-[8px] hover:bg-muted"
                          onClick={() => {
                            if (!a.inactive) visit(a.id)
                          }}
                        >
                          <AccountIcon brand={a.brand} slug={a.slug} provider={a.provider} />
                          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                            <span className="block text-base font-semibold">{a.name}</span>
                            {a.identity !== a.name && (
                              <span className="block text-xs text-muted-foreground">
                                {a.identity}
                              </span>
                            )}
                            {a.inactive ? (
                              <span className="text-xs font-medium text-muted-foreground">
                                Inactive{a.status !== 'active' && ' · ' + a.status} · Manage
                              </span>
                            ) : (
                              <span className="sr-only">Active</span>
                            )}
                          </span>
                          {active && <Check className="size-4 shrink-0 text-primary" />}
                        </Link>
                        {!a.inactive && (
                          <AccountSync org={org} ws={ws} account={a.id} name={a.name} />
                        )}
                        <button
                          type="button"
                          aria-label={(pin ? 'Unpin ' : 'Pin ') + a.name}
                          aria-pressed={pin}
                          data-pin={a.id}
                          className="grid size-[44px] shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted aria-pressed:text-primary"
                          onClick={() => {
                            toggle(a.id)
                            // The row moves between groups. Keep keyboard focus on the same account.
                            requestAnimationFrame(() =>
                              list.current
                                ?.querySelector<HTMLElement>(
                                  '[data-pin="' + CSS.escape(a.id) + '"]'
                                )
                                ?.focus()
                            )
                          }}
                        >
                          <Star className={cn('size-5', pin && 'fill-current')} />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
        )}
      </div>
    </>
  )
}
