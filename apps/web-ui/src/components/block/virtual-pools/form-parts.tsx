import { useFieldContext } from '@cloudrive/shared/hooks'
import { Button, Input } from '@cloudrive/shared/ui'
import { IconArrowDown, IconArrowUp, IconX } from '@tabler/icons-react'

import { control, DialogField } from '../common/settings-form-dialog'

export const inputStyle = control + ' h-[46px]'
export const addButton =
  'h-10 rounded-full border-border px-4 font-extrabold text-[#006abf] shadow-none max-md:h-11 dark:text-primary'

/** A text or size input for the field in context. `unit` shows inside the input. */
export function PoolInput({
  label,
  unit,
  optional,
  placeholder,
  maxLength,
}: {
  label: string
  unit?: string
  optional?: boolean
  placeholder?: string
  maxLength?: number
}) {
  const field = useFieldContext<string>()
  const { errors } = field.state.meta
  const id = field.name
  return (
    <DialogField id={id} label={label} optional={optional} errors={errors}>
      <span className="relative block">
        <Input
          id={id}
          required={!optional}
          inputMode={unit ? 'decimal' : undefined}
          autoComplete="off"
          placeholder={placeholder}
          maxLength={maxLength}
          className={inputStyle + (unit ? ' pr-12' : '')}
          value={field.state.value}
          aria-invalid={!!errors.length}
          aria-describedby={
            [unit && id + '-unit', errors.length && id + '-error'].filter(Boolean).join(' ') ||
            undefined
          }
          onBlur={field.handleBlur}
          onChange={(e) => field.handleChange(unit ? e.target.value.trim() : e.target.value)}
        />
        {unit && (
          <span
            id={id + '-unit'}
            className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground"
          >
            {unit}
          </span>
        )}
      </span>
    </DialogField>
  )
}

/** Reorders or removes one row. `name` tells screen readers which row it belongs to. */
export function RowActions({
  name,
  index,
  count,
  move,
  remove,
}: {
  name: string
  index: number
  count: number
  move: (from: number, to: number) => void
  remove: (index: number) => void
}) {
  const actions = [
    ['Move up', `Move ${name} up`, IconArrowUp, index === 0, () => move(index, index - 1)],
    [
      'Move down',
      `Move ${name} down`,
      IconArrowDown,
      index === count - 1,
      () => move(index, index + 1),
    ],
    ['Remove', `Remove ${name}`, IconX, false, () => remove(index)],
  ] as const
  return (
    <span className="flex shrink-0">
      {actions.map(([title, label, Icon, disabled, run]) => (
        <Button
          key={title}
          type="button"
          size="icon"
          variant="ghost"
          className="size-8 rounded-lg max-md:size-11 pointer-coarse:size-11"
          title={title}
          aria-label={label}
          disabled={disabled}
          onClick={run}
        >
          <Icon />
        </Button>
      ))}
    </span>
  )
}
