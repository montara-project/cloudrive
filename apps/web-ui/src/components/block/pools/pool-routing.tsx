import { useAppForm } from '@cloudrive/shared/hooks'
import { formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { IconArrowDown, IconArrowUp, IconCheck, IconPencil } from '@tabler/icons-react'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Pool } from '@/lib/api/models/pools'

import {
  PoolRoutingSchema,
  routingBody,
  routingForm,
  type PoolRoutingForm,
} from '@/lib/api/dtos/pool-routing'
import { usePoolMutations } from '@/lib/api/queries/pools'

import SettingsFormDialog, { control, DialogField } from '../common/settings-form-dialog'
import { GoogleAccount } from '../drive/shared-controls'
import { accountLabel } from './pool-model'
import { poolHeading, poolOutline } from './pool-parts'

const strategies = {
  most_free: ['Most free space', 'Each file goes to the account with the most free space.'],
  priority: ['Account order', 'Each file goes to the first account in the list that has room.'],
  size_route: [
    'Size or file type',
    'Matching files go to one account. All others go to the account with the most free space.',
  ],
} satisfies Record<PoolRoutingForm['strategy'], [string, string]>

function summary({ upload_routing: routing, members }: Pool) {
  const names = routing.account_ids.flatMap((id) => {
    const member = members.find((m) => m.account_id === id)
    return member ? [accountLabel(member)] : []
  })
  if (routing.strategy === 'most_free' || !names.length) return strategies.most_free[1]
  if (routing.strategy === 'priority') return names.join(' → ')
  const rules = [
    routing.min_size_bytes > 0 && `of ${formatBytes(routing.min_size_bytes)} or more`,
    routing.file_types.length > 0 && `of type ${routing.file_types.join(', ')}`,
  ].filter(Boolean)
  return `Files ${rules.join(' or ')} go to ${names[0]}`
}

export function PoolRoutingSection({ wsId, pool }: { wsId: string; pool: Pool }) {
  const [editing, setEditing] = useState(false)
  return (
    <section className="flex flex-wrap items-center gap-3 rounded-[15px] border p-4 sm:px-6">
      <div className="min-w-0 flex-[1_1_260px] wrap-anywhere">
        <h2 className={poolHeading}>Upload routing</h2>
        <p className="text-muted-foreground">{summary(pool)}</p>
      </div>
      <Button variant="outline" className={poolOutline} onClick={() => setEditing(true)}>
        <IconPencil />
        Edit routing
      </Button>
      {editing && <RoutingDialog wsId={wsId} pool={pool} close={() => setEditing(false)} />}
    </section>
  )
}

function RoutingDialog({ wsId, pool, close }: { wsId: string; pool: Pool; close: () => void }) {
  const { update } = usePoolMutations(wsId, pool.id)
  const form = useAppForm({
    defaultValues: routingForm(pool),
    validators: { onSubmit: PoolRoutingSchema },
    // An error on a hidden field must not block saving.
    canSubmitWhenInvalid: true,
    onSubmit: async ({ value }) => {
      try {
        await update.mutateAsync({ upload_routing: routingBody(value) })
        toast.success('Upload routing saved')
        close()
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  const label = (id: string) => {
    const member = pool.members.find((m) => m.account_id === id)
    return member ? accountLabel(member) : ''
  }
  return (
    <SettingsFormDialog
      title="Upload routing"
      description="Choose which account receives new files. When it has no room, the account with the most free space is used."
      submit={
        <>
          <IconCheck />
          Save routing
        </>
      }
      busy="Saving…"
      pending={update.isPending}
      close={close}
      onSubmit={form.handleSubmit}
    >
      <form.Field name="strategy">
        {(field) => (
          <DialogField id="routing-strategy" label="Send files by">
            <Select
              value={field.state.value}
              onValueChange={(value) => field.handleChange(value as typeof field.state.value)}
              indicatorPosition="right"
            >
              <SelectTrigger
                id="routing-strategy"
                aria-describedby="routing-strategy-detail"
                className={control + ' h-[46px]'}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(strategies).map(([value, [name]]) => (
                  <SelectItem key={value} value={value}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p id="routing-strategy-detail" className="text-sm text-muted-foreground">
              {strategies[field.state.value][1]}
            </p>
          </DialogField>
        )}
      </form.Field>
      <form.Subscribe selector={(state) => state.values.strategy}>
        {(strategy) =>
          strategy === 'priority' ? (
            <form.Field name="order">
              {(field) => {
                const move = (from: number, to: number) => {
                  const next = [...field.state.value]
                  next.splice(to, 0, ...next.splice(from, 1))
                  field.handleChange(next)
                }
                return (
                  <ol
                    aria-label="Account order"
                    className="divide-y overflow-hidden rounded-xl border"
                  >
                    {field.state.value.map((id, i) => (
                      <li key={id} className="flex min-h-[52px] items-center gap-2 px-3.5 py-1.5">
                        <span className="w-5 text-muted-foreground tabular-nums">{i + 1}</span>
                        <GoogleAccount />
                        <strong className="min-w-0 flex-1 truncate" title={label(id)}>
                          {label(id)}
                        </strong>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="max-md:size-11"
                          aria-label={`Move ${label(id)} up`}
                          disabled={i === 0}
                          onClick={() => move(i, i - 1)}
                        >
                          <IconArrowUp />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="max-md:size-11"
                          aria-label={`Move ${label(id)} down`}
                          disabled={i === field.state.value.length - 1}
                          onClick={() => move(i, i + 1)}
                        >
                          <IconArrowDown />
                        </Button>
                      </li>
                    ))}
                  </ol>
                )
              }}
            </form.Field>
          ) : (
            strategy === 'size_route' && (
              <>
                <form.Field name="target">
                  {(field) => (
                    <DialogField
                      id="routing-target"
                      label="Send matching files to"
                      errors={field.state.meta.errors}
                    >
                      <Select
                        value={field.state.value}
                        onValueChange={field.handleChange}
                        indicatorPosition="right"
                      >
                        <SelectTrigger
                          id="routing-target"
                          aria-invalid={!!field.state.meta.errors.length}
                          className={control + ' h-[46px]'}
                        >
                          <SelectValue placeholder="Choose an account" />
                        </SelectTrigger>
                        <SelectContent>
                          {pool.members.map((m) => (
                            <SelectItem key={m.account_id} value={m.account_id}>
                              {accountLabel(m)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </DialogField>
                  )}
                </form.Field>
                {(
                  [
                    ['min_size_mb', 'Files of at least (MB)', 'numeric', '500'],
                    ['file_types', 'Or file types', 'text', 'mp4, mov, image/*'],
                  ] as const
                ).map(([name, title, mode, example]) => (
                  <form.Field key={name} name={name}>
                    {(field) => (
                      <DialogField
                        id={'routing-' + name}
                        label={title}
                        optional
                        errors={field.state.meta.errors}
                      >
                        <Input
                          id={'routing-' + name}
                          inputMode={mode}
                          autoComplete="off"
                          placeholder={example}
                          className={control + ' h-[46px]'}
                          value={field.state.value}
                          aria-invalid={!!field.state.meta.errors.length}
                          aria-describedby={`routing-${name}-error`}
                          onBlur={field.handleBlur}
                          onChange={(e) => {
                            field.handleChange(e.target.value)
                            // Either field is enough, so this also settles the other one's error.
                            const other = name === 'file_types' ? 'min_size_mb' : 'file_types'
                            form.setFieldMeta(other, (meta) => ({ ...meta, errorMap: {} }))
                          }}
                        />
                      </DialogField>
                    )}
                  </form.Field>
                ))}
              </>
            )
          )
        }
      </form.Subscribe>
    </SettingsFormDialog>
  )
}
