'use client'

import { useRef, useState } from 'react'

import { SearchIcon } from '@/components/landing/icons'
import { DOCS_URL } from '@/lib/constants/site'

type Faq = { q: string; a: string; source: string }

const TOPICS: { id: string; label: string; faqs: Faq[] }[] = [
  {
    id: 'files',
    label: 'Your files',
    faqs: [
      {
        q: 'Does Cloudrive copy or move my files?',
        a: 'No. Cloudrive is zero-copy: we index metadata and stream content on demand through the provider’s own API. Your files never leave their original location, and deleting a source disconnects it cleanly.',
        source: 'SOURCE · PROVIDER API · STREAMED ON DEMAND',
      },
      {
        q: 'How is this different from just mounting multiple drives?',
        a: 'Mounting keeps each provider as its own drive, so you still browse and search them one by one. Cloudrive indexes metadata through each provider’s API and streams content on demand, which gives you one drive, one search, and one S3-compatible endpoint — while the files themselves stay where they are.',
        source: 'ONE DRIVE · REST + S3 GATEWAY',
      },
    ],
  },
  {
    id: 'providers',
    label: 'Providers & connecting',
    faqs: [
      {
        q: 'Which providers can I connect?',
        a: 'Google Drive, OneDrive, and Dropbox sign in with OAuth. S3-compatible buckets, SMB network shares, and a local folder use access keys or credentials you enter, and presets such as Proton Drive, pCloud, MEGA, TeraBox, and Backblaze B2 connect through an rclone S3 gateway or an externally synced folder.',
        source: '11 PROVIDERS · OAUTH, KEYS + SYNCED FOLDERS',
      },
      {
        q: 'What happens if I disconnect a provider?',
        a: 'Nothing happens to the files at the provider — Cloudrive never copied them there in the first place. The connection and its stored credential mapping are removed, the account’s files leave your unified drive, and any S3 buckets backed by that account stop working until you reconnect.',
        source: 'FILES UNTOUCHED · BUCKETS STOP',
      },
    ],
  },
  {
    id: 'security',
    label: 'Security & credentials',
    faqs: [
      {
        q: 'Is my data secure?',
        a: 'Your files stay in their providers, and Cloudrive only stores encrypted provider credentials and mappings — never copies of your files. Provider credentials live in a separate encrypted vault, scoped per workspace, and the API refuses to start without its vault key rather than ever writing credentials in plaintext.',
        source: 'ENCRYPTED VAULT · FAIL-CLOSED KEY',
      },
      {
        q: 'Do you store my provider passwords?',
        a: 'For Google Drive, OneDrive, and Dropbox you sign in with the provider itself (OAuth), so Cloudrive never sees those passwords. Access keys and passwords for buckets and network shares are stored only in encrypted form in the vault, and can be removed by disconnecting the account.',
        source: 'OAUTH SIGN-IN · ENCRYPTED VAULT',
      },
    ],
  },
  {
    id: 'self-hosting',
    label: 'Self-hosting',
    faqs: [
      {
        q: 'Can I self-host Cloudrive?',
        a: 'Yes. The API, S3 gateway, and web app ship as one Go server from a single Docker image, with Postgres as the only other service. Local development runs the same stack with Bun and Go on your own machine.',
        source: 'ONE SERVER · DOCKER IMAGE',
      },
      {
        q: 'What do I need to run it?',
        a: 'Bun, Go, and PostgreSQL 18, plus the required server configuration — notably a generated vault key for STORAGE_CREDENTIALS_KEYS. The getting-started guide walks through configuration, migrations, and running every service locally.',
        source: 'POSTGRES · GO + BUN · SETUP GUIDE',
      },
    ],
  },
]

const TOTAL = TOPICS.reduce((n, t) => n + t.faqs.length, 0)

export function FaqClient() {
  const [topicId, setTopicId] = useState(TOPICS[0].id)
  const [query, setQuery] = useState('')
  const [openQ, setOpenQ] = useState(TOPICS[0].faqs[0].q)
  const inputRef = useRef<HTMLInputElement>(null)

  const searching = query.trim().length > 0
  const needle = query.trim().toLowerCase()
  const visible: (Faq & { topic: string })[] = searching
    ? TOPICS.flatMap((t) =>
        t.faqs
          .filter((f) => `${f.q} ${f.a}`.toLowerCase().includes(needle))
          .map((f) => ({ ...f, topic: t.label }))
      )
    : (TOPICS.find((t) => t.id === topicId) ?? TOPICS[0]).faqs.map((f) => ({
        ...f,
        topic: '',
      }))

  function selectTopic(id: string) {
    const topic = TOPICS.find((t) => t.id === id)
    if (!topic) return
    setTopicId(id)
    setQuery('')
    setOpenQ(topic.faqs[0].q)
  }

  function onInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      inputRef.current?.focus()
      inputRef.current?.select()
      return
    }
    if (e.key === 'Escape' && query) {
      setQuery('')
      return
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const i = visible.findIndex((f) => f.q === openQ)
    const next =
      e.key === 'ArrowDown'
        ? visible[(i + 1) % visible.length]
        : visible[(i - 1 + visible.length) % visible.length]
    if (next) setOpenQ(next.q)
  }

  return (
    <div className="overflow-hidden rounded-3xl border border-border bg-white shadow-[0_30px_80px_-40px_rgba(15,23,43,0.25)]">
      <div className="flex items-center gap-3.5 bg-[#f7f9fb] px-6 py-[18px]">
        <SearchIcon className="size-[22px] shrink-0 text-primary" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onInputKeyDown}
          type="search"
          aria-label="Search questions"
          placeholder="copy or move my files?"
          className="min-w-0 flex-1 bg-transparent text-base font-extrabold text-foreground outline-none placeholder:text-[#8a97ab] [&::-webkit-search-cancel-button]:hidden"
        />
        <kbd className="hidden shrink-0 rounded-lg border border-border bg-white px-3 py-1.5 font-mono text-[13px] font-bold text-[#62748e] sm:block">
          ⌘K
        </kbd>
        <span className="shrink-0 text-xs font-bold text-[#8a97ab]">
          {searching ? visible.length : TOTAL} answer{visible.length === 1 && searching ? '' : 's'}
        </span>
      </div>

      <div className="grid md:grid-cols-[300px_1fr]">
        <div className="border-b border-border bg-[#f7f9fb] p-[26px] md:border-r md:border-b-0">
          <p className="font-mono text-[11px] font-bold tracking-wider text-[#8a97ab]">
            {searching ? `RESULTS — ${visible.length} FOUND` : 'TOPICS'}
          </p>
          <div className="mt-4 space-y-2.5">
            {TOPICS.map((t, i) => {
              const isActive = t.id === topicId && !searching
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => selectTopic(t.id)}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-3 text-left transition-colors duration-200 ${
                    isActive ? 'bg-white shadow-sm' : 'hover:bg-white/70'
                  }`}
                >
                  <span
                    className={`pt-px font-mono text-xs font-bold ${isActive ? 'text-primary' : 'text-[#8a97ab]'}`}
                  >
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span
                    className={`flex-1 text-[12.5px] leading-snug ${isActive ? 'font-extrabold text-foreground' : 'font-semibold text-[#62748e]'}`}
                  >
                    {t.label}
                  </span>
                  <span className="font-mono text-[11px] font-bold text-[#8a97ab]">
                    {String(t.faqs.length).padStart(2, '0')}
                  </span>
                </button>
              )
            })}
          </div>
          <p className="mt-5 font-mono text-[11px] font-bold text-[#8a97ab]">
            ESC to clear · ↑↓ to browse
          </p>
        </div>

        <div aria-live="polite">
          {visible.length === 0 ? (
            <p className="px-7 py-[26px] text-[15px] leading-relaxed text-[#62748e]">
              No answers match “{query.trim()}”. Try another word, or ask in the docs below.
            </p>
          ) : (
            visible.map((f) => {
              const open = f.q === openQ
              return (
                <div
                  key={f.q}
                  className={`border-b border-border ${open ? 'bg-white' : 'bg-white'}`}
                >
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenQ(open ? '' : f.q)}
                    className="flex w-full items-center justify-between gap-4 px-7 py-[22px] text-left transition-colors duration-200 hover:bg-[#f7fafd]"
                  >
                    <span className="min-w-0">
                      {searching && (
                        <span className="mb-1 block font-mono text-[10.5px] font-bold tracking-wide text-primary uppercase">
                          {f.topic}
                        </span>
                      )}
                      <span className="text-base font-extrabold text-foreground">{f.q}</span>
                    </span>
                    <span className="font-mono text-xs text-[#8a97ab]" aria-hidden="true">
                      {open ? '×' : '↵'}
                    </span>
                  </button>
                  {open && (
                    <div className="px-7 pb-[22px]">
                      <p className="max-w-[640px] text-[15px] leading-relaxed text-[#62748e]">
                        {f.a}
                      </p>
                      <p className="mt-3 font-mono text-[11px] font-bold tracking-wide text-primary">
                        {f.source}
                      </p>
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </div>

      <div className="flex flex-col items-start justify-between gap-3 bg-[#0b1220] px-6 py-4 sm:flex-row sm:items-center md:px-[26px]">
        <p className="text-[15px] text-[#9fb0c9]">
          Still stuck? Ask in the docs — or search your clouds.
        </p>
        <a
          href={DOCS_URL}
          className="inline-flex shrink-0 items-center gap-2 rounded-full bg-primary px-[18px] py-2.5 text-[15px] font-extrabold text-white transition-colors duration-200 hover:bg-[#106ebe]"
        >
          Search docs →
        </a>
      </div>
    </div>
  )
}
