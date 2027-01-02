'use client'

import { useState } from 'react'

import { ArrowRightIcon, CloseIcon, CloudriveLogo, MenuIcon } from '@/components/landing/icons'

const links = [
  { href: '/#features', label: 'Features' },
  { href: '/#how-it-works', label: 'How it works' },
  { href: '/#integrations', label: 'Integrations' },
  { href: '/#pricing', label: 'Pricing' },
  { href: '/#faq', label: 'FAQ' },
]

export function Navbar() {
  const [open, setOpen] = useState(false)

  return (
    <header className="sticky top-0 z-50 border-b border-border bg-white">
      <nav
        aria-label="Main navigation"
        className="mx-auto flex h-[72px] w-full max-w-[1440px] items-center justify-between px-6 lg:px-[120px]"
      >
        <a href="/" aria-label="Cloudrive home" className="rounded-md">
          <CloudriveLogo />
        </a>

        <ul className="hidden items-center gap-8 lg:flex">
          {links.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                className="text-[15px] font-semibold text-slate-600 transition-colors duration-200 hover:text-foreground"
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>

        <div className="hidden items-center gap-3 lg:flex">
          <a
            href="https://app.cloudrive.us.ci"
            className="rounded-md px-2 py-1 text-[15px] font-bold text-foreground transition-colors duration-200 hover:text-primary"
          >
            Sign in
          </a>
          <a
            href="https://app.cloudrive.us.ci"
            className="inline-flex h-[38px] items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-white transition-colors duration-200 hover:bg-[#106ebe]"
          >
            Get access
            <ArrowRightIcon className="size-4" />
          </a>
        </div>

        <button
          type="button"
          className="inline-flex size-10 items-center justify-center rounded-lg text-foreground transition-colors duration-200 hover:bg-muted lg:hidden"
          aria-expanded={open}
          aria-controls="mobile-menu"
          aria-label={open ? 'Close menu' : 'Open menu'}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <CloseIcon className="size-5" /> : <MenuIcon className="size-5" />}
        </button>
      </nav>

      {open && (
        <div id="mobile-menu" className="border-t border-border bg-white lg:hidden">
          <ul className="mx-auto w-full px-6 py-3">
            {links.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  onClick={() => setOpen(false)}
                  className="block rounded-lg px-3 py-3 text-base font-semibold text-foreground transition-colors duration-200 hover:bg-muted"
                >
                  {link.label}
                </a>
              </li>
            ))}
            <li className="flex items-center gap-3 px-3 pt-2 pb-1">
              <a
                href="https://app.cloudrive.us.ci"
                onClick={() => setOpen(false)}
                className="text-base font-bold text-foreground"
              >
                Sign in
              </a>
              <a
                href="https://app.cloudrive.us.ci"
                onClick={() => setOpen(false)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-primary px-4 py-3 text-sm font-semibold text-white transition-colors duration-200 hover:bg-[#106ebe]"
              >
                Get access
                <ArrowRightIcon className="size-4" />
              </a>
            </li>
          </ul>
        </div>
      )}
    </header>
  )
}
