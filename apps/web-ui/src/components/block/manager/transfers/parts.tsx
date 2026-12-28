import { axiosErrorMessage } from '@cloudrive/shared/lib'
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'

import { isDenied } from '@/components/block/pools/pool-parts'

export function Problem({ error, retry }: { error: unknown; retry: () => void }) {
  if (isDenied(error))
    return (
      <p role="alert" className="p-3 text-sm">
        Only organization owners and admins can transfer files.
      </p>
    )
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 p-3 text-sm">
      <span className="min-w-0 wrap-anywhere">{axiosErrorMessage(error)}</span>
      <Button type="button" size="sm" variant="outline" onClick={retry}>
        Try again
      </Button>
    </div>
  )
}

export function Choice({
  label,
  value,
  options,
  onChange,
  disabled,
  placeholder,
  className,
}: {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
  disabled?: boolean
  placeholder?: string
  className?: string
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled} indicatorPosition="right">
      <SelectTrigger size="sm" aria-label={label} className={className ?? 'w-auto min-w-28'}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
