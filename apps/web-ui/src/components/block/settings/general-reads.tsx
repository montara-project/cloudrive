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
    <section className="@container bg-muted/40 flex flex-col gap-4 rounded-xl border border-border p-3 sm:p-4">
      <div className="flex flex-col gap-0.5">
        <p className="flex items-center gap-2">
          <PartBadge>PART 1</PartBadge>
          <span className="text-lg font-bold">How a file reads</span>
        </p>
        <p className="text-sm text-muted-foreground">
          Preview how language, date format and time zone affect a file row.
        </p>
      </div>

      <div className="relative mx-auto w-full max-w-[1192px]">
        <div className="flex min-h-(--file-row-height) flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-background px-3 py-2">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-[10px] bg-destructive/10 font-geist-mono text-xs font-bold text-destructive">
            PDF
          </span>
          <span className="min-w-0 flex-auto wrap-anywhere text-sm font-bold tracking-tight">
            Q4-board-deck.pdf
          </span>
          <span className="min-w-0 text-sm wrap-anywhere text-primary" aria-label="Modified label">
            {MODIFIED_WORD[draft.language]}
          </span>
          <span className="min-w-0 rounded-lg bg-primary/10 px-2 py-0.5 text-sm font-bold wrap-anywhere text-primary">
            {specimenDate}
          </span>
          <span className="min-w-0 rounded-lg bg-primary/10 px-2 py-0.5 text-sm font-bold wrap-anywhere text-primary">
            {specimenTime}
          </span>
          <span className="tabular-nums text-xs wrap-anywhere text-muted-foreground">8.4 MB</span>
        </div>
      </div>

      <div className="mx-auto grid w-full max-w-[1192px] gap-3 @min-[54rem]:grid-cols-3">
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-white p-2 sm:p-4 shadow-xs dark:bg-card">
          <SectionKey className="text-primary">LANGUAGE</SectionKey>
          <Select
            value={draft.language}
            onValueChange={(value) =>
              onChange({ ...draft, language: value as Models.GeneralLanguage })
            }
          >
            <SelectTrigger
              aria-label="Language"
              className="h-auto min-h-10 w-full rounded-[9px] border-input bg-white text-base md:text-sm text-left [&>span]:line-clamp-none font-semibold shadow-xs dark:bg-card"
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
                className={`inline-flex flex-wrap items-center gap-1.5 rounded-full px-2 py-[3px] text-xs ${draft.language === lang ? 'bg-primary/10 ring-1 ring-primary' : 'bg-muted/60'}`}
              >
                <span className="font-geist-mono text-xs font-bold uppercase">{lang}</span>
                <span
                  className={
                    draft.language === lang ? 'font-semibold text-primary' : 'text-muted-foreground'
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

        <div className="flex flex-col gap-2 rounded-xl border border-border bg-white p-2 sm:p-4 shadow-xs dark:bg-card">
          <SectionKey className="text-primary">DATE FORMAT</SectionKey>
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
                className={`rounded-full px-2 py-[3px] font-geist-mono text-xs ${draft.date_format === f ? 'bg-primary/10 font-bold text-primary ring-1 ring-primary' : 'bg-muted/60 text-muted-foreground'}`}
              >
                {formatSpecimenDate(SPECIMEN_DATE, f, draft.time_zone)}
              </span>
            ))}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            How dates appear in lists and reports.
          </p>
        </div>

        <div className="flex flex-col gap-2 rounded-xl border border-border bg-white p-2 sm:p-4 shadow-xs dark:bg-card">
          <SectionKey className="text-primary">TIME ZONE</SectionKey>
          <Select
            value={draft.time_zone}
            onValueChange={(value) => onChange({ ...draft, time_zone: value })}
          >
            <SelectTrigger
              aria-label="Time zone"
              className="h-auto min-h-10 w-full rounded-[9px] border-input bg-white text-base md:text-sm text-left [&>span]:line-clamp-none font-semibold shadow-xs dark:bg-card"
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
            <span className="inline-flex flex-wrap items-center gap-1.5 rounded-full bg-primary/10 px-2 py-[3px] text-xs">
              Jakarta <span className="font-bold text-primary">{specimenTime}</span>
            </span>
            <span className="inline-flex flex-wrap items-center gap-1.5 rounded-full bg-muted/60 px-2 py-[3px] text-xs text-muted-foreground">
              UTC <span className="font-bold text-foreground">{utcTime}</span>
            </span>
            <span className="inline-flex flex-wrap items-center gap-1.5 rounded-full bg-muted/60 px-2 py-[3px] text-xs text-muted-foreground">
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
        className="h-auto min-h-10 w-full rounded-[9px] border-input bg-white text-base md:text-sm text-left [&>span]:line-clamp-none font-semibold shadow-xs dark:bg-card"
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
