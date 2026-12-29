import type { Icon } from '@tabler/icons-react'

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from '@cloudrive/shared/ui'
import { useId } from 'react'

type RowProps = { icon: Icon; label: string; detail: string; disabled: boolean }
function Description({ icon: Icon, label, detail }: Pick<RowProps, 'icon' | 'label' | 'detail'>) {
  return (
    <span className="flex min-w-0 items-center gap-4">
      <Icon className="size-6 shrink-0 text-muted-foreground" stroke={1.7} aria-hidden />
      <span className="space-y-1">
        <span className="block text-[16px] font-extrabold leading-[22px]">{label}</span>
        <span className="block text-[14.5px] leading-5 text-muted-foreground">{detail}</span>
      </span>
    </span>
  )
}

export function PreferenceSelect<T extends string>({
  value,
  options,
  change,
  ...props
}: RowProps & { value: T; options: { value: T; label: string }[]; change: (next: T) => void }) {
  return (
    <div className="grid items-center gap-3 py-4 min-h-[78px] @min-[37rem]:grid-cols-[minmax(0,1fr)_min(40%,262px)]">
      <Description {...props} />
      <Select
        disabled={props.disabled}
        value={'option:' + value}
        onValueChange={(id) => {
          const option = options.find((o) => 'option:' + o.value === id)
          if (option) change(option.value)
        }}
      >
        <SelectTrigger
          aria-label={props.label}
          className="w-full min-w-0 h-[42px] max-md:h-11 rounded-[10px] border-[#cbdbee] dark:border-input shadow-none px-3.5 font-bold text-left text-[15px] [&>span]:truncate [&>span]:block"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-w-[calc(100vw-2rem)] font-nunito">
          {options.map((o) => (
            <SelectItem key={o.value} value={'option:' + o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

export function PreferenceSwitch({
  checked,
  change,
  ...props
}: RowProps & { checked: boolean; change: (next: boolean) => void }) {
  const id = useId()
  return (
    <label
      htmlFor={id}
      className="flex items-center justify-between min-h-[78px] py-4 gap-3 cursor-pointer"
    >
      <Description {...props} />
      <Switch
        id={id}
        disabled={props.disabled}
        checked={checked}
        onCheckedChange={change}
        aria-label={props.label}
        className="h-[22px] w-10 data-[state=checked]:bg-[#0078d4] data-[state=unchecked]:bg-[#92a7bf] dark:data-[state=unchecked]:bg-slate-500"
        thumbClassName="size-[18px] bg-white shadow-none data-[state=checked]:translate-x-5"
      />
    </label>
  )
}
