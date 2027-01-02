import type { ReactNode } from 'react'

import { Reveal } from '@cloudrive/shared/block/reveal'

import {
  ArrowRightIcon,
  BackblazeMark,
  CheckCircleIcon,
  CheckIcon,
  DropboxMark,
  GoogleDriveMark,
  LocalMark,
  LockSmallIcon,
  MegaMark,
  NetworkShareMark,
  OneDriveMark,
  PCloudMark,
  PlayIcon,
  ProtonMark,
  S3Mark,
  SearchIcon,
} from '@/components/landing/icons'
import { DOCS_URL } from '@/lib/constants/site'

import { FaqClient } from './faq-client'
import { HeroUrl } from './hero-url'
import { WaitlistForm } from './waitlist-form'

const shell = 'mx-auto w-full max-w-[1440px] px-6 lg:px-[120px]'

function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="font-mono text-xs font-bold tracking-[0.18em] text-primary uppercase">
      {children}
    </p>
  )
}

function SectionHeading({
  eyebrow,
  title,
  lede,
  align = 'left',
}: {
  eyebrow: string
  title: string
  lede?: string
  align?: 'center' | 'left'
}) {
  return (
    <Reveal className={align === 'center' ? 'mx-auto max-w-[760px] text-center' : 'max-w-[760px]'}>
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="mt-3 text-[32px] leading-[1.1] font-extrabold tracking-tight text-foreground sm:text-[46px]">
        {title}
      </h2>
      {lede && (
        <p className="mt-3 text-base leading-relaxed text-[#475569] sm:text-lg sm:leading-[1.5]">
          {lede}
        </p>
      )}
    </Reveal>
  )
}

// One catalogue for the ghost tabs, merge curves, source list, and result rows.
const heroProviders: {
  name: string
  color: string
  files: string
  x: number
  y: number
  rot: number
  initial?: string
  Mark?: typeof GoogleDriveMark
}[] = [
  {
    name: 'Google Drive',
    color: '#1a73e8',
    files: '42,318',
    x: -2,
    y: 8,
    rot: -3,
    Mark: GoogleDriveMark,
  },
  { name: 'Dropbox', color: '#0061ff', files: '12,904', x: 205, y: 2, rot: 2, Mark: DropboxMark },
  {
    name: 'OneDrive',
    color: '#0364b8',
    files: '8,211',
    x: 409,
    y: 8,
    rot: -1.5,
    Mark: OneDriveMark,
  },
  {
    name: 'S3 compatible',
    color: '#7aa116',
    files: '155,501',
    x: 614,
    y: 0,
    rot: 2.5,
    Mark: S3Mark,
  },
  {
    name: 'Proton Drive',
    color: '#6d4aff',
    files: '3,120',
    x: 818,
    y: 8,
    rot: -2,
    Mark: ProtonMark,
  },
  {
    name: 'SMB / Network share',
    color: '#7254c6',
    files: '1,846',
    x: 1024,
    y: -1,
    rot: 3,
    Mark: NetworkShareMark,
  },
]

function HeroProviderIcon({ name, className = '' }: { name: string; className?: string }) {
  const provider = heroProviders.find((p) => p.name === name)
  if (provider?.Mark) return <provider.Mark className={className} />
  return (
    <span
      className={`flex items-center justify-center rounded-[3px] bg-[#e8eef5] text-[9px] font-extrabold text-primary ${className}`}
      aria-hidden="true"
    >
      {provider?.initial}
    </span>
  )
}

const heroResults = [
  {
    name: 'Q3-Roadmap.pdf',
    source: 'Google Drive',
    color: '#1a73e8',
    size: '2.4 MB',
    when: 'Edited 2h ago by Maya',
    active: true,
  },
  {
    name: 'Q3-Roadmap-v2.key',
    source: 'Dropbox',
    color: '#0061ff',
    size: '18 MB',
    when: 'Edited yesterday',
    active: false,
  },
  {
    name: 'roadmap-assets/',
    source: 'S3 compatible',
    color: '#7aa116',
    size: '1.1 GB',
    when: 'Added 3d ago',
    active: false,
  },
  {
    name: 'Roadmap review.mp4',
    source: 'OneDrive',
    color: '#0364b8',
    size: '640 MB',
    when: 'Added last week',
    active: false,
  },
  {
    name: 'Roadmap-2027.xlsx',
    source: 'Proton Drive',
    color: '#6d4aff',
    size: '96 KB',
    when: 'Edited 5d ago',
    active: false,
  },
  {
    name: 'roadmap-offsite.jpg',
    source: 'SMB / Network share',
    color: '#7254c6',
    size: '3.8 MB',
    when: 'Added 2 weeks ago',
    active: false,
  },
] as const

const MERGE_CURVE_PATHS = [
  'M89 54 C89 120 560 150 596 158',
  'M294 54 C294 125 565 148 598 158',
  'M498 54 C498 120 580 145 599 158',
  'M702 54 C702 120 620 145 601 158',
  'M906 54 C906 125 635 148 602 158',
  'M1112 54 C1112 120 640 150 604 158',
]

export function Hero() {
  return (
    <section id="top" className="bg-fine-grid overflow-hidden bg-[#f7fafd]">
      <div className={`${shell} pt-[72px] pb-16`}>
        <div className="mx-auto max-w-[760px] text-center">
          <Reveal>
            <p className="inline-flex items-center gap-2 rounded-full border border-border bg-white px-3.5 py-1.5 text-[13px] font-bold text-[#475569] shadow-sm">
              <span className="size-2 rounded-full bg-[#f0a90e]" aria-hidden="true" />
              Now in public beta
            </p>
          </Reveal>

          <Reveal delayMs={80}>
            <h1 className="mt-6 text-[52px] leading-none font-extrabold tracking-tight text-foreground sm:text-[84px] sm:leading-[1.02]">
              All your clouds.
              <span className="block text-primary">One drive.</span>
            </h1>
          </Reveal>

          <Reveal delayMs={160}>
            <p className="mx-auto mt-6 max-w-[720px] text-base leading-relaxed text-[#475569] sm:text-[19px] sm:leading-[1.5]">
              Cloudrive centers every file from Google Drive, Dropbox, OneDrive, S3, and 12+ other
              services into a single drive — searchable, synced, and openable from anywhere. No more
              tab-hopping.
            </p>
          </Reveal>

          <Reveal delayMs={240}>
            <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <a
                href="https://app.cloudrive.us.ci"
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-[22px] text-base font-semibold text-white transition-colors duration-200 hover:bg-[#106ebe] sm:w-auto"
              >
                Get access
                <ArrowRightIcon className="size-[15px]" />
              </a>
              <a
                href="#how-it-works"
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-border bg-white px-[22px] text-base font-semibold text-foreground shadow-sm transition-colors duration-200 hover:bg-[#f7f9fb] sm:w-auto"
              >
                <PlayIcon className="size-[15px]" />
                See how it works
              </a>
            </div>
            <p className="mt-3 text-[13.5px] text-[#62748e]">
              Free during beta · No credit card required
            </p>
          </Reveal>
        </div>

        <Reveal delayMs={320} className="mt-14">
          <div className="relative mx-auto w-full max-w-[1200px] lg:h-[730px]">
            {/* Ghost tabs + merge lines (desktop, absolute stage 1200x730) */}
            <div className="hidden lg:absolute lg:inset-0 lg:block" aria-hidden="true">
              <svg
                viewBox="0 0 1200 730"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
              >
                {heroProviders.map((p, i) => (
                  <path
                    key={p.name}
                    d={MERGE_CURVE_PATHS[i]}
                    fill="none"
                    stroke={p.color}
                    strokeWidth="2.5"
                    strokeDasharray="1 6"
                    strokeLinecap="round"
                    opacity="0.9"
                  />
                ))}
              </svg>
              {heroProviders.map((g) => (
                <div
                  key={g.name}
                  className="absolute flex h-[51px] w-[178px] items-center gap-2 rounded-t-[10px] rounded-b border border-border bg-white px-3 shadow-[0_10px_24px_-16px_rgba(15,23,43,0.35)]"
                  style={{ left: g.x, top: g.y, transform: `rotate(${g.rot}deg)` }}
                >
                  <HeroProviderIcon name={g.name} className="size-5 shrink-0" />
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block truncate text-[12.5px] font-bold text-foreground">
                      {g.name}
                    </span>
                    <span className="block truncate text-[10.5px] text-[#62748e]">
                      Search: “roadmap”
                    </span>
                  </span>
                  <span className="text-xs text-[#94a3b8]">×</span>
                </div>
              ))}
              <div className="absolute top-[84px] left-[820px] z-[3] flex h-[34px] items-center gap-2.5 rounded-full bg-[#0f172b] px-3.5 shadow-lg">
                <span className="text-[13px] font-bold whitespace-nowrap text-[#cbd5e1]">
                  6 tabs, 6 searches
                </span>
                <ArrowRightIcon className="size-3.5 shrink-0 text-white" />
                <span className="text-[13px] font-extrabold whitespace-nowrap text-white">
                  1 tab, 1 search · 38 ms
                </span>
              </div>
            </div>

            {/* Product window */}
            <div className="relative z-[2] overflow-hidden rounded-2xl border border-border bg-white shadow-[0_40px_90px_-32px_rgba(15,23,43,0.35)] lg:absolute lg:inset-x-0 lg:top-[150px]">
              <div className="flex h-[46px] items-center gap-4 bg-[#eef2f6] px-4">
                <div className="flex gap-1.5" aria-hidden="true">
                  <span className="size-[11px] rounded-full bg-[#f87171]" />
                  <span className="size-[11px] rounded-full bg-[#fbbf24]" />
                  <span className="size-[11px] rounded-full bg-[#34d399]" />
                </div>
                <div className="flex h-[38px] items-center gap-2 rounded-t-[10px] bg-white px-3">
                  <img
                    src="/static/images/cloudrive.png"
                    alt=""
                    width={16}
                    height={16}
                    className="size-4"
                  />
                  <span className="text-[12.5px] font-bold whitespace-nowrap text-foreground">
                    Cloudrive — All files
                  </span>
                </div>
              </div>

              <div className="flex h-12 items-center gap-3 px-4">
                <HeroUrl />
                <span className="hidden shrink-0 items-center gap-1.5 rounded-full bg-[#e8f7ef] px-2.5 py-1 text-xs font-bold text-[#0f6b45] sm:inline-flex">
                  <span className="size-[7px] rounded-full bg-[#0f8a55]" aria-hidden="true" />
                  All 6 sources synced
                </span>
              </div>

              <div className="grid sm:grid-cols-[250px_1fr]">
                <aside className="hidden border-r border-border bg-[#fbfcfe] px-3.5 py-[18px] sm:block">
                  <p className="px-2 font-mono text-[10.5px] font-bold tracking-wider text-[#94a3b8]">
                    SOURCES
                  </p>
                  <ul className="mt-2 space-y-1">
                    {heroProviders.map((p) => (
                      <li
                        key={p.name}
                        className="flex h-[34px] items-center gap-2.5 rounded-lg px-2 text-[13px]"
                      >
                        <HeroProviderIcon name={p.name} className="size-4 shrink-0" />
                        <span className="flex-1 truncate font-semibold text-foreground">
                          {p.name}
                        </span>
                        <span className="font-mono text-[11px] text-[#62748e]">{p.files}</span>
                      </li>
                    ))}
                    <li className="flex h-[34px] items-center gap-2.5 rounded-lg px-2 text-[13px] font-bold text-primary">
                      <span className="text-base leading-none">+</span> Connect a source
                    </li>
                  </ul>
                  <p className="mt-10 px-2 text-[11.5px] text-[#62748e]">
                    6 sources · 223,900 files centered
                  </p>
                </aside>

                <div className="px-4 py-[18px] sm:px-6">
                  <div className="flex h-12 items-center gap-2.5 rounded-xl border border-[#e2e8f0] bg-white px-4 shadow-sm">
                    <SearchIcon className="size-4 shrink-0 text-[#62748e]" />
                    <span className="flex-1 text-base font-bold text-foreground">roadmap</span>
                    <kbd className="rounded-md bg-[#f1f5f9] px-[7px] py-0.5 font-mono text-[11px] font-bold text-[#475569]">
                      ⌘K
                    </kbd>
                  </div>
                  <div className="flex items-center justify-between px-1 pt-3 pb-1">
                    <p className="text-[12.5px] font-bold text-foreground">
                      6 results from 6 clouds
                    </p>
                    <p className="font-mono text-[11.5px] text-[#62748e]">38 ms</p>
                  </div>
                  <ul>
                    {heroResults.map((r) => (
                      <li
                        key={r.name}
                        className={`flex h-[46px] items-center gap-3.5 rounded-lg px-2.5 transition-colors duration-150 hover:bg-[#f3f9fe] ${
                          r.active ? 'bg-[#f3f9fe]' : ''
                        }`}
                      >
                        <span
                          className="flex size-5 shrink-0 items-center justify-center rounded text-[7px] font-black text-white"
                          style={{ backgroundColor: r.color }}
                          aria-hidden="true"
                        >
                          {r.name.split('.').pop()?.replace('/', '').slice(0, 3).toUpperCase() ||
                            '•••'}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-sm font-bold text-foreground">
                          {r.name}
                        </span>
                        <span className="hidden w-[170px] shrink-0 items-center gap-1.5 md:flex">
                          <HeroProviderIcon name={r.source} className="size-[18px] shrink-0" />
                          <span className="truncate text-xs font-semibold text-[#475569]">
                            {r.source}
                          </span>
                        </span>
                        <span className="hidden w-14 shrink-0 text-right font-mono text-[11.5px] text-[#62748e] sm:block">
                          {r.size}
                        </span>
                        <span className="hidden w-40 shrink-0 truncate text-right text-xs text-[#62748e] lg:block">
                          {r.when}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  )
}

/* ================= Problem ================= */

const repeatSearches = [
  { color: '#1a73e8', n: '1/6' },
  { color: '#9b7bff', n: '2/6' },
  { color: '#f0a90e', n: '3/6' },
  { color: '#e17100', n: '4/6' },
  { color: '#0f766e', n: '5/6' },
  { color: '#64748b', n: '6/6', last: true },
]

const dupes = [
  { name: 'Board-deck-final.pptx', meta: 'Google Drive · 12 Mar · 24 MB' },
  { name: 'Board-deck-final (1).pptx', meta: 'Dropbox · 14 Mar · 24 MB' },
  { name: 'Board-deck-FINAL-v2.pptx', meta: 'OneDrive · 15 Mar · 26 MB' },
]

const consoles = [
  { name: 'Google Drive', rule: 'Anyone with the link', color: '#1a73e8' },
  { name: 'Dropbox', rule: 'Shared folder member', color: '#9b7bff' },
  { name: 'Amazon S3', rule: 'IAM bucket policy', color: '#e17100' },
  { name: 'Box', rule: 'Collaborator: Viewer', color: '#0f766e' },
  { name: 'OneDrive', rule: 'SharePoint site member', color: '#f0a90e' },
]

const pains = [
  {
    num: '01',
    title: 'Six tabs to find one file',
    body: 'Drive for docs, Dropbox for assets, S3 for archives. Search means searching the same thing six times.',
    evidence: (
      <div className="space-y-[5px] rounded-[14px] bg-white p-4 shadow-sm">
        {repeatSearches.map((r) => (
          <div key={r.n} className="flex h-6 items-center gap-2 rounded-md bg-[#f8fafc] px-2">
            <span
              className="size-2.5 shrink-0 rounded-[3px]"
              style={{ backgroundColor: r.color }}
              aria-hidden="true"
            />
            <span className="flex-1 truncate font-mono text-[11px] text-[#475569]">
              search “roadmap”
            </span>
            <span
              className={`font-mono text-[10.5px] font-bold ${r.last ? 'text-[#c02626]' : 'text-[#94a3b8]'}`}
            >
              {r.n}
            </span>
          </div>
        ))}
      </div>
    ),
  },
  {
    num: '02',
    title: 'Duplicates everywhere',
    body: 'The same deck downloaded, re-uploaded, and forked across clouds until nobody knows which copy is current.',
    evidence: (
      <div className="space-y-2 rounded-[14px] bg-white p-4 shadow-sm">
        {dupes.map((d) => (
          <div key={d.name} className="rounded-lg px-2.5 py-1.5">
            <p className="truncate text-[12.5px] font-bold text-foreground">{d.name}</p>
            <p className="truncate text-[11px] text-[#62748e]">{d.meta}</p>
          </div>
        ))}
        <p className="px-2.5 pt-1 text-[12.5px] font-extrabold text-[#c02626]">
          Which one is current?
        </p>
      </div>
    ),
  },
  {
    num: '03',
    title: 'Permissions in chaos',
    body: 'Every provider has its own sharing model, so access audits turn into archaeology across five admin consoles.',
    evidence: (
      <div className="space-y-1.5 rounded-[14px] bg-white p-4 shadow-sm">
        {consoles.map((c) => (
          <div key={c.name} className="flex h-7 items-center gap-2 rounded-md bg-[#f8fafc] px-2">
            <span
              className="h-4 w-1 shrink-0 rounded-full"
              style={{ backgroundColor: c.color }}
              aria-hidden="true"
            />
            <span className="shrink-0 text-[11.5px] font-bold text-foreground">{c.name}</span>
            <span className="min-w-0 flex-1 truncate text-right font-mono text-[10.5px] text-[#475569]">
              {c.rule}
            </span>
          </div>
        ))}
      </div>
    ),
  },
]

export function Problem() {
  return (
    <section className="bg-white">
      <div className={`${shell} py-16 sm:py-[104px]`}>
        <SectionHeading
          eyebrow="The problem"
          title="Your files live in six places. Your work lives in none of them."
          lede="Cloud storage solved storing files. It created a new problem: your team's knowledge is scattered across disconnected services that don't talk to each other."
        />
        <ul className="mt-10 grid gap-6 md:grid-cols-3">
          {pains.map((pain, i) => (
            <Reveal key={pain.title} delayMs={i * 80}>
              <li className="h-full rounded-[20px] bg-[#f8fafc] p-6">
                <div className="h-[214px]">{pain.evidence}</div>
                <p className="mt-4 font-mono text-xs font-bold text-[#c02626]">{pain.num}</p>
                <h3 className="mt-1.5 text-[22px] font-extrabold text-foreground">{pain.title}</h3>
                <p className="mt-2 text-[15.5px] leading-[1.5] text-[#475569]">{pain.body}</p>
              </li>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  )
}

/* ================= Features ================= */

const callouts = [
  {
    n: 1,
    title: 'Universal search',
    body: 'One search bar across every connected cloud. Filter by source, type, owner, or date — results in milliseconds.',
  },
  {
    n: 2,
    title: 'Zero-copy architecture',
    body: 'Cloudrive indexes and links; it never duplicates. Your files stay in place, your storage bills stay the same.',
  },
  {
    n: 3,
    title: 'End-to-end encryption',
    body: 'AES-256 at rest, TLS 1.3 in transit, and per-workspace keys. OAuth only — we never see your passwords.',
  },
  {
    n: 4,
    title: 'Live two-way sync',
    body: "Edits flow both directions in real time. Change a file in Dropbox and it's updated in Cloudrive — and back — instantly.",
  },
  {
    n: 5,
    title: 'One permissions model',
    body: "Share once, honoring each source's native rules. Audit who can see what from a single console.",
  },
  {
    n: 6,
    title: 'Unified version timeline',
    body: 'Every revision from every provider on one timeline. Restore any version of any file in two clicks.',
  },
]

const sharePeople = [
  { initials: 'MK', name: 'Maya Krishnan', role: 'Owner', bg: '#7c3aed' },
  { initials: 'TO', name: 'Tom Okafor', role: 'Can edit', bg: '#ea580c' },
  { initials: 'EV', name: 'Elena Vasquez', role: 'Can view', bg: '#059669' },
]

const versions = [
  { v: 'v4', when: 'Today 10:12', src: 'Google Drive · Maya' },
  { v: 'v3', when: 'Mon 14:40', src: 'Dropbox · Tom' },
  { v: 'v2', when: '2 Dec', src: 'OneDrive · Elena' },
  { v: 'v1', when: '28 Nov', src: 'Google Drive · Maya' },
]

function FeatureMock() {
  return (
    <div className="rounded-[18px] border border-border bg-white p-5 shadow-[0_32px_70px_-28px_rgba(15,23,43,0.3)]">
      <div className="flex h-10 items-center gap-2.5 rounded-[10px] bg-[#f1f5f9] px-3.5">
        <SearchIcon className="size-4 shrink-0 text-[#62748e]" />
        <span className="flex-1 truncate text-[13.5px] text-[#62748e]">
          Search every cloud at once…
        </span>
        {['Source', 'Type', 'Owner', 'Date'].map((f) => (
          <span
            key={f}
            className="hidden shrink-0 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-[#475569] shadow-sm sm:block"
          >
            {f}
          </span>
        ))}
      </div>

      <div className="mt-4 flex gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-[#fdecec] font-mono text-[11px] font-bold text-[#c02626]">
          PDF
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[19px] font-extrabold text-foreground">Q3-Roadmap.pdf</p>
          <div className="mt-1 flex flex-wrap gap-x-7 gap-y-1.5">
            <span className="rounded-full bg-[#eaf2fd] px-2 py-[3px] text-[11.5px] font-bold text-[#1a5fc0]">
              Google Drive › Planning · 0 bytes copied
            </span>
            <span className="flex items-center gap-1 rounded-full bg-[#e8f7ef] px-2 py-[3px] text-[11.5px] font-bold text-[#0f6b45]">
              Synced 2 s ago
            </span>
            <span className="flex items-center gap-1 rounded-full bg-[#f1f5f9] px-2 py-[3px] text-[11.5px] font-bold text-[#334155]">
              <LockSmallIcon className="size-3" /> AES-256 · WS key
            </span>
          </div>
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-[220px_1fr]">
        <div className="rounded-[10px] bg-[#f8fafc] p-[18px]">
          <p className="text-[15px] font-extrabold text-foreground">Q3 Roadmap</p>
          <div className="mt-4 space-y-2" aria-hidden="true">
            <div className="h-2.5 w-3/4 rounded-full bg-[#e2e8f0]" />
            <div className="h-2.5 w-full rounded-full bg-[#e2e8f0]" />
            <div className="h-2.5 w-5/6 rounded-full bg-[#e2e8f0]" />
            <div className="h-2.5 w-2/3 rounded-full bg-[#e2e8f0]" />
            <div className="mt-4 h-16 rounded-lg bg-white shadow-sm">
              <div className="flex h-8 items-end gap-1.5 p-2">
                {[40, 65, 50, 85, 70].map((h, i) => (
                  <span
                    key={i}
                    className="flex-1 rounded-t bg-primary/70"
                    style={{ height: `${h}%` }}
                  />
                ))}
              </div>
            </div>
            <div className="h-2.5 w-4/5 rounded-full bg-[#e2e8f0]" />
            <div className="h-2.5 w-3/5 rounded-full bg-[#e2e8f0]" />
          </div>
        </div>

        <div className="space-y-3.5">
          <div className="rounded-[10px] border border-border p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-extrabold text-foreground">Who can open it</p>
              <span className="rounded-full bg-primary px-2.5 py-1 text-[11.5px] font-bold text-white">
                Share
              </span>
            </div>
            <ul className="mt-2 space-y-2">
              {sharePeople.map((p) => (
                <li key={p.initials} className="flex items-center gap-2">
                  <span
                    className="flex size-6 shrink-0 items-center justify-center rounded-full text-[9.5px] font-extrabold text-white"
                    style={{ backgroundColor: p.bg }}
                    aria-hidden="true"
                  >
                    {p.initials}
                  </span>
                  <span className="flex-1 truncate text-[12.5px] font-semibold text-foreground">
                    {p.name}
                  </span>
                  <span className="text-[11.5px] text-[#62748e]">{p.role}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2.5 font-mono text-[10.5px] text-[#62748e]">
              Follows Google Drive&apos;s link rule: restricted
            </p>
          </div>

          <div className="rounded-[10px] border border-border p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-extrabold text-foreground">Versions</p>
              <span className="text-[11.5px] font-bold text-primary">Restore v3</span>
            </div>
            <ul className="mt-2 space-y-1.5">
              {versions.map((v) => (
                <li key={v.v} className="flex items-center gap-2 text-[11.5px]">
                  <span className="w-6 shrink-0 font-mono font-bold text-foreground">{v.v}</span>
                  <span className="w-20 shrink-0 text-foreground">{v.when}</span>
                  <span className="truncate text-[#62748e]">{v.src}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  )
}

export function Features() {
  return (
    <section id="features" className="scroll-mt-[72px] bg-[#f7fafd]">
      <div className={`${shell} py-16 sm:py-[104px]`}>
        <SectionHeading
          eyebrow="Features"
          title="Everything your clouds do, in one place"
          lede="Cloudrive sits on top of the providers you already use and gives them a single, coherent interface. Here is one file, opened from the search above."
        />

        {/* Desktop: annotated stage */}
        <div className="relative mx-auto mt-12 hidden max-w-[1200px] lg:block">
          <div className="grid grid-cols-[220px_1fr_220px] items-center gap-[60px]">
            <ol className="space-y-10">
              {callouts.slice(0, 3).map((c) => (
                <li key={c.n}>
                  <p className="flex items-center gap-2 text-base font-extrabold text-foreground">
                    <span className="flex size-[22px] items-center justify-center rounded-full bg-primary text-[11px] font-extrabold text-white">
                      {c.n}
                    </span>
                    {c.title}
                  </p>
                  <p className="mt-1.5 text-sm leading-[1.5] text-[#475569]">{c.body}</p>
                </li>
              ))}
            </ol>
            <FeatureMock />
            <ol className="space-y-10">
              {callouts.slice(3).map((c) => (
                <li key={c.n}>
                  <p className="flex items-center gap-2 text-base font-extrabold text-foreground">
                    <span className="flex size-[22px] items-center justify-center rounded-full bg-primary text-[11px] font-extrabold text-white">
                      {c.n}
                    </span>
                    {c.title}
                  </p>
                  <p className="mt-1.5 text-sm leading-[1.5] text-[#475569]">{c.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>

        {/* Below lg: mock + stacked callouts */}
        <div className="mt-12 lg:hidden">
          <FeatureMock />
          <ol className="mt-10 grid gap-6 sm:grid-cols-2">
            {callouts.map((c) => (
              <li key={c.n}>
                <p className="flex items-center gap-2 text-base font-extrabold text-foreground">
                  <span className="flex size-[22px] items-center justify-center rounded-full bg-primary text-[11px] font-extrabold text-white">
                    {c.n}
                  </span>
                  {c.title}
                </p>
                <p className="mt-1.5 text-sm leading-[1.5] text-[#475569]">{c.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  )
}

/* ================= How it works ================= */

const steps = [
  {
    title: 'Connect your accounts',
    body: 'Authorize each provider with OAuth in about two minutes. No migration, no uploads, nothing moves.',
    visual: (
      <>
        <p className="font-mono text-[11px] font-bold tracking-wider text-[#62748e]">6 TABS OPEN</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {heroProviders.map((p) => (
            <span
              key={p.name}
              className="flex h-[30px] items-center gap-1.5 rounded-t-lg rounded-b-[3px] bg-white px-2.5 text-[11.5px] font-bold text-foreground shadow-sm"
            >
              <HeroProviderIcon name={p.name} className="size-3.5 shrink-0" />
              <span className="truncate">{p.name}</span>
            </span>
          ))}
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-xs font-bold text-[#0f6b45]">
          <CheckCircleIcon className="size-4" /> 6 of 6 authorized with OAuth · 2 min
        </p>
      </>
    ),
  },
  {
    title: 'Cloudrive centers everything',
    body: 'We index every file, folder, and permission into one unified drive with a single search index.',
    visual: (
      <>
        <p className="font-mono text-[11px] font-bold tracking-wider text-[#62748e]">MERGING</p>
        <div className="mt-3 space-y-3">
          {[
            { label: 'Files & folders', count: '223,900', pct: 100, color: '#0078d4' },
            { label: 'Permissions', count: '18,402', pct: 100, color: '#0078d4' },
            { label: 'Versions', count: '61,233', pct: 72, color: '#5aa7e6' },
          ].map((row) => (
            <div key={row.label}>
              <div className="flex items-center justify-between text-[12.5px]">
                <span className="font-bold text-foreground">{row.label}</span>
                <span className="text-[#475569]">{row.count}</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#e2e8f0]">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${row.pct}%`, backgroundColor: row.color }}
                />
              </div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-[#62748e]">
          Nothing is copied. Only names, sizes and access rules.
        </p>
      </>
    ),
  },
  {
    title: 'Work from one drive',
    body: 'Open, search, share, and edit everything — on web, desktop, and mobile — while files stay at the source.',
    visual: (
      <>
        <p className="font-mono text-[11px] font-bold tracking-wider text-[#62748e]">1 TAB</p>
        <span className="mt-3 flex h-[30px] items-center gap-1.5 rounded-t-lg rounded-b-[3px] bg-white px-2.5 text-[11.5px] font-bold text-foreground shadow-sm">
          <span className="size-2.5 shrink-0 rounded-[3px] bg-primary" aria-hidden="true" />
          Cloudrive — All files
        </span>
        <div className="mt-3 grid grid-cols-3 gap-2.5">
          {[
            { n: 'Web', s: 'cloudrive.us.ci' },
            { n: 'Desktop', s: 'macOS · Windows' },
            { n: 'Mobile', s: 'iOS · Android' },
          ].map((d) => (
            <span key={d.n} className="rounded-xl bg-white p-3 shadow-sm">
              <span className="block text-[13px] font-extrabold text-foreground">{d.n}</span>
              <span className="mt-0.5 block truncate text-[11px] text-[#62748e]">{d.s}</span>
            </span>
          ))}
        </div>
      </>
    ),
  },
]

export function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-[72px] bg-white">
      <div className={`${shell} py-16 sm:py-[104px]`}>
        <SectionHeading eyebrow="How it works" title="Centered in minutes, not weekends" />
        <ol className="mt-12 grid gap-6 md:grid-cols-3">
          {steps.map((step, i) => (
            <Reveal key={step.title} delayMs={i * 100}>
              <li className="flex h-full flex-col">
                <div className="h-[220px] rounded-[20px] bg-[#f7fafd] p-[18px]">{step.visual}</div>
                <div className="mt-4 flex items-start gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-[15px] font-extrabold text-white">
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="text-[22px] leading-tight font-extrabold text-foreground">
                      {step.title}
                    </h3>
                    <p className="mt-1.5 text-base leading-[1.5] text-[#475569]">{step.body}</p>
                  </div>
                </div>
              </li>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  )
}

/* ================= Integrations + Stats ================= */

// Mirrors the web-ui provider catalogue. See docs/integrations.md.
const integrations: {
  name: string
  sub: string
  initial?: string
  img?: string
  Mark?: typeof GoogleDriveMark
}[] = [
  { name: 'Google Drive', sub: 'Sign in with Google', Mark: GoogleDriveMark },
  { name: 'OneDrive', sub: 'Sign in with Microsoft', Mark: OneDriveMark },
  { name: 'Dropbox', sub: 'Sign in with Dropbox', Mark: DropboxMark },
  { name: 'Proton Drive', sub: 'rclone S3 gateway', Mark: ProtonMark },
  { name: 'pCloud', sub: 'rclone S3 gateway', Mark: PCloudMark },
  { name: 'MEGA', sub: 'rclone or MEGA S4', Mark: MegaMark },
  { name: 'TeraBox', sub: 'Externally synced folder', img: '/static/providers/terabox.jpg' },
  { name: 'Backblaze B2', sub: 'S3-compatible storage', Mark: BackblazeMark },
  { name: 'S3 compatible', sub: 'Bucket and access keys', Mark: S3Mark },
  { name: 'SMB / Network share', sub: 'SMB username and password', Mark: NetworkShareMark },
  { name: 'Local', sub: 'Local folder', Mark: LocalMark },
]

const stats = [
  { value: '11+', label: 'Cloud providers' },
  { value: '2.1B', label: 'Files centered' },
  { value: '40k', label: 'Teams on board' },
  { value: '99.99%', label: 'Uptime SLA' },
]

export function Integrations() {
  return (
    <section id="integrations" className="scroll-mt-[72px] bg-[#f7fafd]">
      <div className={`${shell} py-16 sm:py-[104px]`}>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-[640px]">
            <SectionHeading
              eyebrow="Integrations"
              title="Every major cloud, first-class"
              lede="Connect as many sources as you want. New providers ship monthly — vote on what's next."
            />
          </div>
          <a
            href={`${DOCS_URL}/integrations`}
            className="group inline-flex items-center gap-1.5 text-[15px] font-extrabold text-primary hover:text-[#106ebe]"
          >
            Vote on the next provider
            <ArrowRightIcon className="size-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </a>
        </div>

        <ul className="mt-10 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {integrations.map((p, i) => (
            <Reveal key={p.name} delayMs={(i % 4) * 60}>
              <li className="flex h-[76px] items-center gap-3.5 rounded-xl border border-border bg-white px-[18px] shadow-sm">
                {p.Mark ? (
                  <span
                    className="flex size-9 shrink-0 items-center justify-center"
                    aria-hidden="true"
                  >
                    <p.Mark className="size-6" />
                  </span>
                ) : p.img ? (
                  <img
                    src={p.img}
                    alt=""
                    width={24}
                    height={24}
                    className="size-6 shrink-0 rounded-[5px] object-cover"
                    aria-hidden="true"
                  />
                ) : (
                  <span
                    className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#e8eef5] text-base font-extrabold text-primary"
                    aria-hidden="true"
                  >
                    {p.initial}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-extrabold text-foreground">
                    {p.name}
                  </span>
                  <span className="block truncate text-[12.5px] text-[#62748e]">{p.sub}</span>
                </span>
                <CheckCircleIcon className="size-4 shrink-0 text-[#0f8a55]" />
              </li>
            </Reveal>
          ))}
        </ul>

        <p className="mt-6 text-[15px] text-[#475569]">
          Plus Slack, Notion, and Zapier on Pro plans.
        </p>

        <Reveal delayMs={120} className="mt-10">
          <div
            className="bg-fine-grid-blue rounded-[20px] px-10 py-8"
            aria-label="Cloudrive by the numbers"
          >
            <dl className="grid grid-cols-2 gap-y-8 lg:grid-cols-4">
              {stats.map((s, i) => (
                <div
                  key={s.label}
                  className={`px-2 lg:px-7 ${i > 0 ? 'lg:border-l lg:border-white/35' : 'lg:pl-0'}`}
                >
                  <dd className="text-5xl font-extrabold tracking-tight text-white">{s.value}</dd>
                  <dt className="mt-2 text-[15px] font-semibold text-white/85">{s.label}</dt>
                </div>
              ))}
            </dl>
          </div>
        </Reveal>
      </div>
    </section>
  )
}

export function Stats() {
  return null
}

/* ================= Testimonials (version history) ================= */

const commits = [
  {
    ver: 'v4',
    hash: 'a3f9c1',
    date: 'TODAY',
    quote:
      '“We cut our ‘where is the latest file?’ threads by 80%. Cloudrive is the first tab my team opens every morning.”',
    initials: 'MK',
    avatarBg: '#7c3aed',
    name: 'Maya Krishnan',
    role: 'Head of Operations, Nimbus Labs',
    metric: '+80% FEWER THREADS',
    diff: '+ latest version, always on top',
    head: true,
  },
  {
    ver: 'v3',
    hash: '7b2e04',
    date: 'MON 14:40',
    quote:
      '“Pointing S3 buckets and Google Drives at one interface took ten minutes. Zero migration, zero downtime.”',
    initials: 'TO',
    avatarBg: '#ea580c',
    name: 'Tom Okafor',
    role: 'Platform Lead, Dataship',
    metric: '10 MIN TO CONNECT',
    diff: '− migration, − downtime',
    head: false,
  },
  {
    ver: 'v2',
    hash: '91d7aa',
    date: '28 NOV',
    quote:
      '“One permissions console for five clouds ended our audit nightmares. Security signed off in a week.”',
    initials: 'EV',
    avatarBg: '#059669',
    name: 'Elena Vasquez',
    role: 'CISO, Quantify',
    metric: '1 WEEK TO SIGN-OFF',
    diff: '+ signed off by security',
    head: false,
  },
]

export function Testimonials() {
  return (
    <section aria-label="What customers say" className="bg-[#f7f9fb]">
      <div className={`${shell} py-16 sm:py-[88px]`}>
        <Reveal className="max-w-[760px]">
          <Eyebrow>Testimonials — Version History</Eyebrow>
          <h2 className="mt-3 text-[32px] leading-[1.1] font-extrabold tracking-tight text-foreground sm:text-[46px]">
            Teams stop tab-hopping
            <span className="block">on day one</span>
          </h2>
          <p className="mt-3 max-w-[640px] text-base leading-relaxed text-[#62748e] sm:text-lg sm:leading-[1.5]">
            Every quote below is a revision of the same file: the latest version of where work
            lives. Newest on top.
          </p>
          <p className="mt-4 inline-flex items-center gap-[18px] rounded-xl bg-white px-3.5 py-2.5 shadow-sm">
            <span className="font-mono text-[13px] font-bold text-foreground">
              where-work-lives.md
            </span>
            <span className="font-mono text-[11px] font-bold tracking-wider text-[#8a97ab]">
              3 REVISIONS · NEWEST FIRST
            </span>
          </p>
        </Reveal>

        <div className="mt-9 flex flex-wrap items-center justify-between gap-3">
          <span className="rounded-full bg-[#0b1220] px-4 py-2 font-mono text-[11px] font-bold text-white">
            HEAD → v4 · RESTORED TODAY
          </span>
          <span className="font-mono text-xs font-bold text-[#8a97ab]">
            git log / testimonials — newest first
          </span>
        </div>

        <Reveal delayMs={120}>
          <ol className="mt-4 overflow-hidden rounded-3xl bg-[#0b1220] shadow-[0_36px_80px_-32px_rgba(11,18,32,0.55)]">
            {commits.map((c) => (
              <li
                key={c.ver}
                className={`relative flex gap-6 px-8 py-[26px] ${c.head ? 'bg-[#101a2e]' : ''}`}
              >
                <div className="flex w-[84px] shrink-0 flex-col items-center gap-2.5 max-sm:hidden">
                  <span
                    className={`flex size-[52px] items-center justify-center rounded-full font-mono text-[15px] font-bold text-white ${
                      c.head ? 'bg-primary' : 'bg-[#1b2a45]'
                    }`}
                  >
                    {c.ver}
                  </span>
                  <span className="font-mono text-[11px] font-bold text-[#8a97ab]">{c.hash}</span>
                  <span className="font-mono text-[10px] font-bold tracking-wider text-[#8a97ab]">
                    {c.date}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <blockquote className="max-w-[700px] text-lg leading-[1.35] font-extrabold text-white sm:text-xl">
                    {c.quote}
                  </blockquote>
                  <div className="mt-3.5 flex items-center gap-3">
                    <span
                      className="flex size-11 shrink-0 items-center justify-center rounded-full text-base font-extrabold text-white"
                      style={{ backgroundColor: c.avatarBg }}
                      aria-hidden="true"
                    >
                      {c.initials}
                    </span>
                    <span>
                      <span className="block text-base font-extrabold text-white">{c.name}</span>
                      <span className="block text-[12.5px] text-[#9fb0c9]">{c.role}</span>
                    </span>
                  </div>
                </div>
                <div className="hidden w-[210px] shrink-0 flex-col items-end gap-2.5 self-center lg:flex">
                  <span
                    className={`rounded-full px-3.5 py-2 font-mono text-[11px] font-bold whitespace-nowrap text-white ${
                      c.head ? 'bg-primary' : 'bg-[#1b2a45]'
                    }`}
                  >
                    {c.metric}
                  </span>
                  <span className="font-mono text-[11px] font-bold text-[#8a97ab]">{c.diff}</span>
                </div>
              </li>
            ))}
            <li className="flex flex-wrap items-center justify-between gap-3 bg-[#0e1828] px-8 py-[18px]">
              <span className="font-mono text-xs font-bold text-[#7e97bd]">
                + 3 revisions&nbsp;&nbsp;&nbsp;− 0 conflicts&nbsp;&nbsp;·&nbsp;&nbsp;restored
                anytime
              </span>
              <a
                href="#features"
                className="inline-flex items-center gap-2 rounded-full bg-primary px-[18px] py-2.5 text-[15px] font-extrabold text-white transition-colors duration-200 hover:bg-[#106ebe]"
              >
                Restore any version →
              </a>
            </li>
          </ol>
        </Reveal>
      </div>
    </section>
  )
}

/* ================= Pricing (plates) ================= */

const plateColors = ['#1a73e8', '#9b7bff', '#f0a90e', '#e17100', '#0f766e', '#64748b']

const plans = [
  {
    name: 'FREE',
    nameColor: 'text-primary',
    price: '$0',
    period: 'forever',
    desc: 'For personal cloud-hopping.',
    dark: false,
    plateLabel: '3 OF 6 PLATES',
    plateCount: 3,
    plateExtra: null as string | null,
    quotaLabel: '10 GB UNIFIED CACHE',
    quotaValue: '10 GB',
    quotaPct: 30,
    features: [
      '3 connected sources',
      '10 GB unified cache',
      'Universal search',
      'Community support',
    ],
    cta: 'Start for free',
    ctaHref: '#waitlist',
    ctaDark: false,
  },
  {
    name: 'PRO',
    nameColor: 'text-[#4c9eff]',
    price: '$12',
    period: 'per month',
    desc: 'For professionals who live in their files.',
    dark: true,
    plateLabel: 'UNLIMITED PLATES',
    plateCount: 6,
    plateExtra: '∞',
    quotaLabel: '2 TB UNIFIED CACHE',
    quotaValue: '2 TB',
    quotaPct: 82,
    features: [
      'Unlimited sources',
      'Version timeline + restore',
      'Priority sync queue',
      'Desktop & mobile apps',
      'Everything in Free',
    ],
    cta: 'Get access',
    ctaHref: 'https://app.cloudrive.us.ci',
    ctaDark: true,
  },
  {
    name: 'TEAM',
    nameColor: 'text-primary',
    price: '$29',
    period: 'per user / month',
    desc: 'For teams that share everything.',
    dark: false,
    plateLabel: '6+ PLATES · SHARED KEY',
    plateCount: 6,
    plateExtra: 'KEY',
    quotaLabel: 'SHARED TEAM DRIVE',
    quotaValue: 'TEAM',
    quotaPct: 64,
    features: [
      'Everything in Pro',
      'SSO / SAML + SCIM',
      'Admin & audit console',
      'API access',
      'Shared team drive',
    ],
    cta: 'Talk to sales',
    ctaHref: '#waitlist',
    ctaDark: false,
  },
]

export function Pricing() {
  return (
    <section id="pricing" className="scroll-mt-[72px] bg-[#f6f8fb]">
      <div className={`${shell} py-16 sm:py-[100px]`}>
        <SectionHeading
          eyebrow="Sheet 07 · Pricing"
          title="Pay by the number of plates you run"
          lede="Start free while we're in beta. Upgrade when your clouds multiply."
        />

        <div className="mt-10 grid items-start gap-7 lg:grid-cols-3">
          {plans.map((plan, i) => (
            <Reveal key={plan.name} delayMs={i * 80} className="h-full">
              <div
                className={`flex h-full flex-col rounded-[22px] p-[30px] shadow-[0_24px_50px_-28px_rgba(15,23,43,0.28)] ${
                  plan.dark ? 'bg-[#0b1220]' : 'border border-border bg-white'
                }`}
              >
                <div className="flex items-center justify-between">
                  <h3
                    className={`font-mono text-[13px] font-bold tracking-wider ${plan.nameColor}`}
                  >
                    {plan.name}
                  </h3>
                  {plan.dark && (
                    <span className="rounded-full bg-primary px-3 py-[5px] text-xs font-black text-white">
                      Most popular
                    </span>
                  )}
                </div>

                <p className="mt-2.5 flex items-baseline gap-2.5">
                  <span
                    className={`text-[52px] leading-none font-black tracking-tight ${
                      plan.dark ? 'text-white' : 'text-foreground'
                    }`}
                  >
                    {plan.price}
                  </span>
                  <span
                    className={`text-[15px] font-bold ${plan.dark ? 'text-[#9fb8dc]' : 'text-[#62748e]'}`}
                  >
                    {plan.period}
                  </span>
                </p>
                <p
                  className={`mt-2 text-base font-semibold ${plan.dark ? 'text-[#b9c8df]' : 'text-[#62748e]'}`}
                >
                  {plan.desc}
                </p>

                <div className="mt-5">
                  <p
                    className={`font-mono text-[11px] ${plan.dark ? 'text-[#94a3b8]' : 'text-[#62748e]'}`}
                  >
                    {plan.plateLabel}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-hidden="true">
                    {Array.from({ length: plan.plateCount }).map((_, pi) =>
                      plan.dark || pi < 3 || plan.name === 'TEAM' ? (
                        <span
                          key={pi}
                          className="size-7 rounded-md"
                          style={{ backgroundColor: plateColors[pi] }}
                        />
                      ) : (
                        <span
                          key={pi}
                          className="size-7 rounded-md border-2 border-dashed border-[#cbd5e1]"
                        />
                      )
                    )}
                    {plan.plateExtra && (
                      <span
                        className={`flex h-7 items-center justify-center rounded-md px-2 text-[11px] font-bold ${
                          plan.dark ? 'bg-white text-[#0b1220]' : 'bg-primary text-white'
                        }`}
                      >
                        {plan.plateExtra}
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-4">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className={plan.dark ? 'text-[#7e97bd]' : 'text-[#62748e]'}>
                      {plan.quotaLabel}
                    </span>
                    <span className={plan.dark ? 'text-white' : 'text-foreground'}>
                      {plan.quotaValue}
                    </span>
                  </div>
                  <div
                    className={`mt-2 h-3 overflow-hidden rounded-full ${plan.dark ? 'bg-[#1e3355]' : 'bg-[#e8eef6]'}`}
                  >
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${plan.quotaPct}%` }}
                    />
                  </div>
                </div>

                <hr
                  className={`my-5 border-0 border-t ${plan.dark ? 'border-[#26324a]' : 'border-border'}`}
                />

                <ul className="flex-1 space-y-4">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-center gap-2.5">
                      <CheckIcon
                        className={`size-4 shrink-0 ${plan.dark ? 'text-[#4c9eff]' : 'text-primary'}`}
                      />
                      <span
                        className={`text-[15px] font-bold ${
                          plan.dark ? 'text-[#dce9fa]' : 'text-foreground'
                        }`}
                      >
                        {f}
                      </span>
                    </li>
                  ))}
                </ul>

                <a
                  href={plan.ctaHref}
                  className={`mt-8 inline-flex h-[50px] items-center justify-center rounded-full text-base font-black transition-colors duration-200 ${
                    plan.ctaDark
                      ? 'bg-primary text-white hover:bg-[#106ebe]'
                      : plan.dark
                        ? 'bg-white text-primary hover:bg-[#f1f5f9]'
                        : 'border-2 border-primary text-primary hover:bg-primary hover:text-white'
                  }`}
                >
                  {plan.cta}
                </a>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ================= FAQ ================= */

export function Faq() {
  return (
    <section id="faq" className="scroll-mt-[72px] bg-white">
      <div className={`${shell} py-16 sm:py-[88px]`}>
        <Reveal className="max-w-[760px]">
          <Eyebrow>FAQ — Topics &amp; Search</Eyebrow>
          <h2 className="mt-3 text-[32px] leading-[1.1] font-extrabold tracking-tight text-foreground sm:text-[46px]">
            Questions,
            <span className="block">answered</span>
          </h2>
          <p className="mt-3 max-w-[640px] text-base leading-relaxed text-[#62748e] sm:text-lg sm:leading-[1.5]">
            Browse by topic, or search every answer at once — no tab-hopping to find it.
          </p>
        </Reveal>
        <Reveal delayMs={120} className="mt-7">
          <FaqClient />
        </Reveal>
      </div>
    </section>
  )
}

/* ================= Final CTA (One Search) ================= */

const ctaChips = [
  { label: 'Google Drive', color: '#1a73e8' },
  { label: 'S3 / B2', color: '#22b07d' },
  { label: 'OneDrive', color: '#f0a90e' },
  { label: 'Dropbox', color: '#9b7bff' },
]

export function CtaSection() {
  return (
    <section id="waitlist" className="bg-fine-grid-dark scroll-mt-[72px] text-white">
      <div className={`${shell} py-16 sm:py-24`}>
        <div className="grid items-center gap-12 lg:grid-cols-[640px_1fr]">
          <div>
            <Reveal>
              <p className="font-mono text-xs font-bold tracking-[0.18em] text-[#4c9eff] uppercase">
                Beta invites roll out weekly
              </p>
              <h2 className="mt-4 text-[36px] leading-[1.1] font-extrabold tracking-tight text-white sm:text-[46px]">
                Stop tab-hopping.
                <span className="block">Start centering.</span>
              </h2>
              <p className="mt-3 max-w-[560px] text-lg leading-[1.5] text-[#b9c8df]">
                Join the waitlist and be first to connect every cloud you use to a single drive.
              </p>
            </Reveal>
            <Reveal delayMs={140} className="mt-9">
              <WaitlistForm />
            </Reveal>
            <Reveal delayMs={220}>
              <ul className="mt-2 flex flex-wrap gap-2.5" aria-label="Supported clouds">
                {ctaChips.map((chip) => (
                  <li
                    key={chip.label}
                    className="flex items-center gap-2 rounded-full bg-[#101a2e] px-4 py-2 text-xs font-bold text-[#c9d9ef] ring-1 ring-white/10"
                  >
                    <span
                      className="size-[9px] rounded-full"
                      style={{ backgroundColor: chip.color }}
                      aria-hidden="true"
                    />
                    {chip.label}
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>

          <Reveal delayMs={200} className="hidden lg:block">
            <div className="relative ml-auto h-[440px] w-[520px] max-w-full" aria-hidden="true">
              <div className="grid h-[440px] grid-cols-[repeat(5,84px)] auto-rows-[84px] content-start gap-4 overflow-hidden rounded-[20px] border border-[#2a4a73] bg-[#101a2e] p-5">
                {Array.from({ length: 20 }).map((_, i) => {
                  const highlight = i === 7
                  return (
                    <div
                      key={i}
                      className={`flex flex-col gap-1.5 rounded-[14px] border border-[#26324a] p-3.5 ${
                        highlight ? 'bg-primary' : 'bg-[#16273f]'
                      }`}
                    >
                      <span
                        className={`h-2 w-10 shrink-0 rounded-full ${
                          highlight ? 'bg-white' : 'bg-[#3a5a85]'
                        }`}
                      />
                      <span
                        className={`font-mono text-[9px] font-bold whitespace-nowrap ${
                          highlight ? 'text-white' : 'text-[#7e97bd]'
                        }`}
                      >
                        {highlight ? 'Q3 › report' : `file_${i + 1}.pdf`}
                      </span>
                    </div>
                  )
                })}
              </div>
              <div className="pointer-events-none absolute top-[30px] left-[42px] size-[300px] rounded-full bg-[#bfe3ff]/13 shadow-[0_18px_40px_rgba(0,120,212,0.2)] ring-[3px] ring-[#9fd0ff]" />
              <div className="pointer-events-none absolute top-[80px] left-[84px] h-[56px] w-[110px] rotate-[24deg] rounded-[100%] bg-white/18 blur-[1px]" />
              <div className="absolute top-[325px] left-[269px] h-[28px] w-[128px] rotate-45 rounded-full bg-[#e8f1fd]" />
              <p className="absolute top-[380px] left-[190px] w-[198px] font-mono text-[11px] font-bold tracking-wider whitespace-nowrap text-[#7e97bd]">
                ONE SEARCH → EVERY CLOUD BELOW
              </p>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  )
}

/* ================= Footer ================= */

const footerColumns = [
  {
    heading: 'Product',
    links: [
      { label: 'Features', href: '/#features' },
      { label: 'Pricing', href: '/#pricing' },
      { label: 'Integrations', href: '/#integrations' },
      { label: 'Changelog', href: '/' },
      { label: 'Status', href: '/' },
    ],
  },
  {
    heading: 'Company',
    links: [
      { label: 'About', href: '/' },
      { label: 'Blog', href: '/' },
      { label: 'Careers', href: '/' },
      { label: 'Contact', href: '/contact' },
    ],
  },
  {
    heading: 'Legal',
    links: [
      { label: 'Privacy', href: '/privacy' },
      { label: 'Terms', href: '/terms' },
      { label: 'DPA', href: '/privacy' },
      { label: 'Security', href: '/privacy' },
    ],
  },
]

export function Footer() {
  return (
    <footer className="overflow-hidden bg-[#070d18] text-white">
      <div className={`${shell} pt-16`}>
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[380px_1fr_1fr_1fr] lg:gap-10">
          <div>
            <span className="inline-flex items-center gap-2.5">
              <img
                src="/static/images/cloudrive.png"
                alt=""
                aria-hidden="true"
                width={26}
                height={26}
                className="size-[26px]"
              />
              <span className="text-base leading-[1.45] font-extrabold text-white">Cloudrive</span>
            </span>
            <p className="mt-3.5 max-w-[340px] text-[15px] leading-[1.45] text-[#9fb0c9]">
              One drive for every cloud. Built for teams whose files live everywhere.
            </p>
            <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-[#1b2a45] bg-[#101a2e] px-3.5 py-2 font-mono text-[11px] font-bold text-[#9fb0c9]">
              <span className="size-2 rounded-full bg-[#22b07d]" aria-hidden="true" />
              ALL SYSTEMS OPERATIONAL
            </p>
          </div>
          {footerColumns.map(({ heading, links }) => (
            <nav key={heading} aria-label={heading}>
              <p className="text-[15px] leading-[1.45] font-extrabold text-white">{heading}</p>
              <ul className="mt-3 space-y-3 leading-[1.45]">
                {links.map(({ label, href }) => (
                  <li key={label}>
                    <a
                      href={href}
                      className="text-[15px] leading-[1.45] text-[#9fb0c9] transition-colors duration-200 hover:text-white"
                    >
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="flex flex-col items-start justify-between gap-3 border-t border-[#1b2a45] py-5 sm:flex-row sm:items-center">
          <p className="text-[15px] leading-[1.45] text-[#9fb0c9]">
            © {new Date().getFullYear()} Cloudrive, Inc. All rights reserved.
          </p>
          <p className="text-[15px] font-extrabold text-white">All your clouds. One drive.</p>
        </div>

        <div aria-hidden="true" className="flex h-[185px] items-center justify-center">
          <p className="text-center text-[64px] leading-[0.85] font-black tracking-tight whitespace-nowrap text-[#0e1b30] select-none sm:text-[160px]">
            cloudrive
          </p>
        </div>
      </div>
    </footer>
  )
}
