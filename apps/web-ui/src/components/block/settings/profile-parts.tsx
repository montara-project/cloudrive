import { Input } from '@cloudrive/shared/ui'

export type ProfileDraft = {
  first_name: string
  last_name: string
  job_title: string
  bio: string
  phone: string
}

export const FIELD_META = {
  name: { label: 'FULL NAME', color: '#7f22fe' },
  job: { label: 'JOB TITLE', color: '#0f8a55' },
  bio: { label: 'BIO', color: '#b97d02' },
  email: { label: 'EMAIL ADDRESS', color: '#0078d4' },
  phone: { label: 'PHONE NUMBER', color: '#c02626' },
} as const

export const initialsOf = (name: string, email: string) =>
  (name.trim() || email)
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'U'

export const sameDraft = (a: ProfileDraft, b: ProfileDraft) =>
  a.first_name === b.first_name &&
  a.last_name === b.last_name &&
  a.job_title === b.job_title &&
  a.bio === b.bio &&
  a.phone === b.phone

export function changedFields(draft: ProfileDraft, saved: ProfileDraft): Array<keyof ProfileDraft> {
  const fields: Array<keyof ProfileDraft> = []
  if (draft.first_name !== saved.first_name || draft.last_name !== saved.last_name)
    fields.push('first_name')
  if (draft.job_title !== saved.job_title) fields.push('job_title')
  if (draft.bio !== saved.bio) fields.push('bio')
  if (draft.phone !== saved.phone) fields.push('phone')
  return fields
}

export function changeTitle(field: keyof ProfileDraft, draft: ProfileDraft): string {
  switch (field) {
    case 'first_name':
      return `Name updated: ${[draft.first_name, draft.last_name].filter(Boolean).join(' ') || '—'}`
    case 'job_title':
      return draft.job_title.trim()
        ? `Job title added: ${draft.job_title.trim()}`
        : 'Job title removed'
    case 'bio':
      return 'Bio updated'
    case 'phone':
      return draft.phone.trim() ? `Phone added: ${draft.phone.trim()}` : 'Phone removed'
    case 'last_name':
      return 'Name updated'
  }
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, '')
  if (digits.length <= 5) return phone
  return `${digits.slice(0, 4)} •••• ${digits.slice(-4)}`
}

export function Satellite({
  color,
  label,
  where,
  note,
  footer,
  children,
}: {
  color: string
  label: string
  where: string
  note?: string
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="flex w-full min-w-0 flex-col gap-2">
      <div className="flex items-center gap-1.5">
        <span
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: color }}
          aria-hidden="true"
        />
        <span className="font-geist-mono text-[10px] font-bold tracking-[0.8px]" style={{ color }}>
          {label}
        </span>
        <span className="flex-1" aria-hidden="true" />
        <span className="text-[11px] whitespace-nowrap text-muted-foreground">{where}</span>
      </div>
      <div className="rounded-xl border border-border bg-card p-3 shadow-xs">{children}</div>
      {note && <p className="text-[11.5px] leading-relaxed text-muted-foreground">{note}</p>}
      {footer}
    </div>
  )
}

export function MiniAvatar({ initials, color }: { initials: string; color: string }) {
  return (
    <span
      className="flex size-7 shrink-0 items-center justify-center rounded-full text-[10.5px] font-extrabold text-white"
      style={{ backgroundColor: color }}
      aria-hidden="true"
    >
      {initials}
    </span>
  )
}

export function BadgeField({
  meta,
  tag,
  input,
  children,
}: {
  meta: { label: string; color: string }
  tag?: string
  input?: boolean
  children: React.ReactNode
}) {
  return (
    <div className={`flex flex-col gap-[3px] py-2.5 ${input ? '' : 'border-b border-border/60'}`}>
      <div className="flex items-center gap-1.5">
        <span
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: meta.color }}
          aria-hidden="true"
        />
        <span className="font-geist-mono text-[10px] font-bold tracking-[0.8px] text-muted-foreground">
          {meta.label}
        </span>
        <span className="flex-1" aria-hidden="true" />
        {tag && <span className="text-[10.5px] text-muted-foreground">{tag}</span>}
      </div>
      <div className="flex items-center gap-1">{children}</div>
    </div>
  )
}

export function InlineInput({
  value,
  onChange,
  className,
  placeholder,
  ariaLabel,
  inputMode,
}: {
  value: string
  onChange: (value: string) => void
  className?: string
  placeholder: string
  ariaLabel: string
  inputMode?: 'tel' | 'text'
}) {
  return (
    <Input
      aria-label={ariaLabel}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      inputMode={inputMode}
      className={`h-auto min-w-0 flex-1 basis-0 border-0 bg-transparent p-0 shadow-none outline-none placeholder:font-medium placeholder:text-muted-foreground/60 focus-visible:ring-0 dark:bg-transparent ${className ?? 'text-sm font-semibold'}`}
    />
  )
}
