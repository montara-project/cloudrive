import z from 'zod'

import type { Pool, PoolRouting } from '../models/pools'

import { fileTypesField, parseFileTypes } from './file-types'
import { MIB } from './manager-balance'

export const PoolRoutingSchema = z
  .object({
    strategy: z.enum(['most_free', 'priority', 'size_route']),
    order: z.array(z.string()),
    target: z.string(),
    min_size_mb: z
      .string()
      .refine((v) => !v || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 5_000_000), {
        message: 'Enter a whole number from 1 to 5,000,000, or leave it empty',
      }),
    file_types: fileTypesField,
  })
  .superRefine((value, ctx) => {
    if (value.strategy !== 'size_route') return
    if (!value.target)
      ctx.addIssue({ code: 'custom', path: ['target'], message: 'Choose an account' })
    if (!value.min_size_mb && !parseFileTypes(value.file_types).length)
      ctx.addIssue({
        code: 'custom',
        path: ['min_size_mb'],
        message: 'Enter a minimum size, file types, or both',
      })
  })
export type PoolRoutingForm = z.infer<typeof PoolRoutingSchema>

/** Accounts that left the pool drop out. New ones go to the end. */
export function routingForm({
  upload_routing: saved,
  members,
}: Pick<Pool, 'upload_routing' | 'members'>): PoolRoutingForm {
  const ids = members.map((m) => m.account_id)
  const kept = saved.account_ids.filter((id) => ids.includes(id))
  return {
    strategy: saved.strategy,
    order: [...new Set([...kept, ...ids])],
    target: saved.strategy === 'size_route' ? (kept[0] ?? '') : '',
    min_size_mb: saved.min_size_bytes
      ? String(Math.max(1, Math.round(saved.min_size_bytes / MIB)))
      : '',
    file_types: saved.file_types.join(', '),
  }
}

export function routingBody(form: PoolRoutingForm): PoolRouting {
  const rule = form.strategy === 'size_route'
  return {
    strategy: form.strategy,
    account_ids: rule ? [form.target] : form.strategy === 'priority' ? form.order : [],
    min_size_bytes: rule ? Number(form.min_size_mb) * MIB : 0,
    file_types: rule ? parseFileTypes(form.file_types) : [],
  }
}
