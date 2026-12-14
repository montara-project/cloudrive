import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@cloudrive/shared/ui'

import type { Models } from '@/lib/api/models'

import {
  DATE_FORMATS,
  LANGUAGES,
  LANGUAGE_NAMES,
  MODIFIED_WORD,
  SPECIMEN_DATE,
  TIME_ZONES,
  formatSpecimenDate,
  formatSpecimenTime,
  PartBadge,
  SectionKey,
} from './general-parts'

export function ReadsCard({
  draft,
  onChange,
}: {
  draft: Models.GeneralPrefs
  onChange: (prefs: Models.GeneralPrefs) => void
}) {
  const specimenDate = formatSpecimenDate(SPECIMEN_DATE, draft.date_format, draft.time_zone)
  const specimenTime = formatSpecimenTime(SPECIMEN_DATE, draft.time_zone)
  const utcTime = formatSpecimenTime(SPECIMEN_DATE, 'UTC')
  return (
    <section className="@container bg-fine-grid-board flex flex-col gap-4 rounded-2xl border border-border p-6">
      <div className="flex flex-col gap-0.5">
        <p className="flex items-center gap-2">
          <PartBadge>PART 1</PartBadge>
          <span className="font-nunito text-[17px] font-bold">How a file reads</span>
        </p>
        <p className="text-[12.5px] text-muted-foreground">
          One row from My Drive, at 2× size. The three settings below change the words, the date and
          the time you see.
        </p>
      </div>

      <div className="relative mx-auto w-full max-w-[1192px]">
        <div className="flex min-h-[84px] flex-wrap items-center gap-x-4 gap-y-2 rounded-[14px] border border-[#d6dee8] bg-white px-6 py-3 shadow-[0_6px_18px_rgba(15,23,43,0.07)] dark:bg-card">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-[#fdecec] font-geist-mono text-xs font-bold text-[#c02626]">
            PDF
          </span>
          <span className="min-w-0 flex-1 truncate font-nunito text-2xl font-bold tracking-tight">
            Q4-board-deck.pdf
          </span>
          <span
            className="min-w-0 font-nunito text-[22px] whitespace-nowrap text-[#7c3aed]"
            aria-label="Modified label"
          >
            {MODIFIED_WORD[draft.language]}
          </span>
          <span className="min-w-0 rounded-lg bg-[#e3f0fb] px-2 py-0.5 font-nunito text-[22px] leading-snug font-bold whitespace-nowrap text-[#0060ab]">
            {specimenDate}
          </span>
          <span className="min-w-0 rounded-lg bg-[#e3f6ec] px-2 py-0.5 font-nunito text-[22px] leading-snug font-bold whitespace-nowrap text-[#0f6b45]">
            {specimenTime}
          </span>
          <span className="font-geist-mono text-lg whitespace-nowrap text-muted-foreground">
            8.4 MB
          </span>
        </div>

        <svg
          className="pointer-events-none absolute inset-x-0 top-[84px] hidden h-[66px] w-full @min-[1080px]:block"
          viewBox="0 0 1192 66"
          fill="none"
          aria-hidden="true"
          preserveAspectRatio="none"
        >
          <path d="M790 0v16H24v50" stroke="#7c3aed" strokeWidth="1.8" />
          <path d="M922.5 0v32H428v34" stroke="#0060ab" strokeWidth="1.8" />
          <path d="M1049.5 0v48H832v18" stroke="#0f6b45" strokeWidth="1.8" />
        </svg>
      </div>

      <div className="mx-auto grid w-full max-w-[1192px] gap-5 pt-[66px] @min-[1080px]:grid-cols-3">
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-white p-4 shadow-xs dark:bg-card">
          <SectionKey className="text-[#7c3aed]">LANGUAGE</SectionKey>
          <Select
            value={draft.language}
            onValueChange={(value) =>
              onChange({ ...draft, language: value as Models.GeneralLanguage })
            }
          >
            <SelectTrigger
              aria-label="Language"
              className="h-[38px] w-full rounded-[9px] border-[#cbd5e1] bg-white text-[13.5px] font-semibold shadow-xs dark:bg-card"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LANGUAGES.map((lang) => (
                <SelectItem key={lang} value={lang}>
                  {LANGUAGE_NAMES[lang]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex flex-wrap gap-1.5" aria-hidden="true">
            {LANGUAGES.map((lang) => (
              <span
                key={lang}
                className={`inline-flex items-center gap-1.5 rounded-full px-2 py-[3px] text-[11px] ${draft.language === lang ? 'bg-[#f3efff] ring-1 ring-[#7c3aed]/40' : 'bg-muted/60'}`}
              >
                <span className="font-geist-mono text-[10px] font-bold uppercase">{lang}</span>
                <span
                  className={
                    draft.language === lang
                      ? 'font-semibold text-[#7c3aed]'
                      : 'text-muted-foreground'
                  }
                >
                  {MODIFIED_WORD[lang]}
                </span>
              </span>
            ))}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Interface language for this account. Also sets &quot;Modified&quot;, &quot;Shared&quot;
            and &quot;3 files&quot;.
          </p>
        </div>

        <div className="flex flex-col gap-2 rounded-xl border border-border bg-white p-4 shadow-xs dark:bg-card">
          <SectionKey className="text-[#0060ab]">DATE FORMAT</SectionKey>
          <DateFormatSelect
            value={draft.date_format}
            onChange={(value) => onChange({ ...draft, date_format: value })}
            options={DATE_FORMATS.map((f) => ({
              value: f,
              label: formatSpecimenDate(SPECIMEN_DATE, f, draft.time_zone),
            }))}
            ariaLabel="Date format"
          />
          <div className="flex flex-wrap gap-1.5" aria-hidden="true">
            {DATE_FORMATS.map((f) => (
              <span
                key={f}
                className={`rounded-full px-2 py-[3px] font-geist-mono text-[11px] ${draft.date_format === f ? 'bg-[#e3f0fb] font-bold text-[#0060ab] ring-1 ring-[#0060ab]/30' : 'bg-muted/60 text-muted-foreground'}`}
              >
                {formatSpecimenDate(SPECIMEN_DATE, f, draft.time_zone)}
              </span>
            ))}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            How dates appear in lists and reports.
          </p>
        </div>

        <div className="flex flex-col gap-2 rounded-xl border border-border bg-white p-4 shadow-xs dark:bg-card">
          <SectionKey className="text-[#0f6b45]">TIME ZONE</SectionKey>
          <Select
            value={draft.time_zone}
            onValueChange={(value) => onChange({ ...draft, time_zone: value })}
          >
            <SelectTrigger
              aria-label="Time zone"
              className="h-[38px] w-full rounded-[9px] border-[#cbd5e1] bg-white text-[13.5px] font-semibold shadow-xs dark:bg-card"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TIME_ZONES.map((tz) => (
                <SelectItem key={tz.value} value={tz.value}>
                  {tz.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex flex-wrap gap-1.5" aria-hidden="true">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e3f6ec] px-2 py-[3px] text-[11px]">
              Jakarta <span className="font-bold text-[#0f6b45]">{specimenTime}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/60 px-2 py-[3px] text-[11px] text-muted-foreground">
              UTC <span className="font-bold text-foreground">{utcTime}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/60 px-2 py-[3px] text-[11px] text-muted-foreground">
              New York{' '}
              <span className="font-bold text-foreground">
                {formatSpecimenTime(new Date('2026-12-11T02:12:00Z'), 'America/New_York')} · 10 Dec
              </span>
            </span>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Used for file activity timestamps. {specimenTime} here is {utcTime} UTC.
          </p>
        </div>
      </div>
    </section>
  )
}

function DateFormatSelect({
  value,
  onChange,
  options,
  ariaLabel,
}: {
  value: Models.GeneralDateFormat
  onChange: (value: Models.GeneralDateFormat) => void
  options: Array<{ value: Models.GeneralDateFormat; label: string }>
  ariaLabel: string
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as Models.GeneralDateFormat)}>
      <SelectTrigger
        aria-label={ariaLabel}
        className="h-[38px] w-full rounded-[9px] border-[#cbd5e1] bg-white text-[13.5px] font-semibold shadow-xs dark:bg-card"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((opt) => (
          <SelectItem key={opt.value} value={opt.value}>
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
