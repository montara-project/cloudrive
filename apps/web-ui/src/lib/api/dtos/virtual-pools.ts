import { requiredString } from '@cloudrive/shared/lib'
import z from 'zod'

import type { VirtualPolicy, VirtualPool, VirtualRule } from '../models/virtual-pools'

export type VirtualPoolInput = {
  name: string
  policy: VirtualPolicy
  rules: VirtualRule[]
  members: {
    account_id: string
    priority: number
    reserve_bytes: number
    limit_bytes: number | null
  }[]
}

const GIB = 1024 ** 3
const MIB = 1024 ** 2

const show = (bytes: number | null | undefined, unit: number) =>
  bytes == null ? '' : String(Number((bytes / unit).toFixed(2)))

// The field rounds to two decimals and may write 5 as 5.00. An untouched field keeps the exact stored value.
const read = (text: string, unit: number, saved: number | null) =>
  text === ''
    ? null
    : saved !== null && Number(text) === Number(show(saved, unit))
      ? saved
      : Math.round(Number(text) * unit)

const size = z
  .string()
  .refine(
    (v) =>
      v === '' || (/^\d+(\.\d+)?$/.test(v) && Number.isSafeInteger(Math.round(Number(v) * GIB))),
    'Enter a valid size'
  )
const saved = z.number().nullable()

export const VirtualPoolFormSchema = z
  .object({
    name: requiredString('name')
      .trim()
      .min(1, 'Enter a name')
      .max(255, 'Use 255 characters or fewer'),
    policy: z.enum(['priority', 'most_free', 'round_robin', 'rules']),
    members: z
      .array(
        z.object({
          account_id: z.string(),
          reserve_gb: size,
          limit_gb: size.refine(
            (v) => v === '' || Number(v) > 0,
            'Enter more than 0, or leave empty'
          ),
          reserve_bytes: saved,
          limit_bytes: saved,
        })
      )
      .min(1, 'Add at least one account')
      .max(50, 'A pool can have at most 50 accounts'),
    rules: z
      .array(
        z.object({
          account_id: z.string(),
          prefix: z.string(),
          extensions: z.string(),
          min_mb: size,
          max_mb: size,
          min_bytes: saved,
          max_bytes: saved,
        })
      )
      .max(100, 'A pool can have at most 100 rules'),
  })
  .superRefine((form, ctx) => {
    // Rules are only sent with the rules policy, so hidden ones must not block saving.
    if (form.policy !== 'rules') return
    if (!form.rules.length)
      ctx.addIssue({ code: 'custom', path: ['rules'], message: 'Add at least one rule' })
    form.rules.forEach((rule, i) => {
      if (!form.members.some((m) => m.account_id === rule.account_id))
        ctx.addIssue({
          code: 'custom',
          path: ['rules', i, 'account_id'],
          message: 'Choose an account in this pool',
        })
      if (rule.min_mb && rule.max_mb && Number(rule.min_mb) > Number(rule.max_mb))
        ctx.addIssue({
          code: 'custom',
          path: ['rules', i, 'max_mb'],
          message: 'Must not be below the minimum',
        })
    })
  })
export type VirtualPoolForm = z.infer<typeof VirtualPoolFormSchema>

export const newMember = (account_id: string): VirtualPoolForm['members'][number] => ({
  account_id,
  reserve_gb: '',
  limit_gb: '',
  reserve_bytes: null,
  limit_bytes: null,
})
export const newRule = (): VirtualPoolForm['rules'][number] => ({
  account_id: '',
  prefix: '',
  extensions: '',
  min_mb: '',
  max_mb: '',
  min_bytes: null,
  max_bytes: null,
})

export function virtualPoolForm(pool?: VirtualPool): VirtualPoolForm {
  if (!pool) return { name: '', policy: 'priority', members: [], rules: [] }
  return {
    name: pool.name,
    policy: pool.policy,
    members: [...pool.members]
      .sort((a, b) => a.priority - b.priority || a.account_id.localeCompare(b.account_id))
      .map((m) => ({
        account_id: m.account_id,
        // Zero means "no extra reserve", which the empty field says more clearly.
        reserve_gb: show(m.reserve_bytes || null, GIB),
        limit_gb: show(m.limit_bytes, GIB),
        reserve_bytes: m.reserve_bytes || null,
        limit_bytes: m.limit_bytes,
      })),
    rules: pool.rules.map((r) => ({
      account_id: r.account_id,
      prefix: r.prefix ?? '',
      extensions: (r.extensions ?? []).join(', '),
      min_mb: show(r.min_bytes, MIB),
      max_mb: show(r.max_bytes, MIB),
      min_bytes: r.min_bytes ?? null,
      max_bytes: r.max_bytes ?? null,
    })),
  }
}

const extensionList = (text: string) => [
  ...new Set(
    text
      .toLowerCase()
      .split(/[\s,]+/)
      .map((e) => e.replace(/^\*?\.+/, ''))
      .filter(Boolean)
  ),
]

export const memberInput = (m: VirtualPoolForm['members'][number], priority: number) => ({
  account_id: m.account_id,
  priority,
  reserve_bytes: read(m.reserve_gb, GIB, m.reserve_bytes) ?? 0,
  limit_bytes: read(m.limit_gb, GIB, m.limit_bytes),
})

/** The order of the list is the priority. */
export function virtualPoolBody(form: VirtualPoolForm): VirtualPoolInput {
  return {
    name: form.name.trim(),
    policy: form.policy,
    members: form.members.map(memberInput),
    rules:
      form.policy !== 'rules'
        ? []
        : form.rules.map((r) => {
            const extensions = extensionList(r.extensions)
            const min = read(r.min_mb, MIB, r.min_bytes)
            const max = read(r.max_mb, MIB, r.max_bytes)
            return {
              account_id: r.account_id,
              ...(r.prefix && { prefix: r.prefix }),
              ...(extensions.length && { extensions }),
              ...(min !== null && { min_bytes: min }),
              ...(max !== null && { max_bytes: max }),
            }
          }),
  }
}
