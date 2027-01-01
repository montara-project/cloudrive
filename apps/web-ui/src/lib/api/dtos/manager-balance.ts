import z from 'zod'

import { fileTypesField, parseFileTypes } from './file-types'

export const MIB = 1024 * 1024

export type BalancePolicyBody = {
  enabled: boolean
  interval_hours: number
  trigger_percent: number
  target_percent: number
  min_size_bytes: number
  min_age_days: number
  max_items: number
  destination_account_ids: string[]
  shared_files: 'ownership' | 'copy' | 'skip'
  /** Set for an archive rule, which ignores the levels, destinations and shared files. */
  archive_target_account_id: string | null
  archive_types: string[]
}
export type BalancePolicy = BalancePolicyBody & {
  account_id: string
  account_name: string
  email: string
  next_run_at: string | null
  last_run_at: string | null
  last_result: string
  archive_target_name: string | null
  updated_at: string | null
}
export type ProposalItem = {
  id: string
  file_id: string
  name: string
  size_bytes: number
  modified_at: string | null
  shared: boolean
  destination_account_id: string
  destination_name: string
  destination_provider: string | null
  method: 'transfer' | 'ownership'
  same_folder: boolean
  state: 'proposed' | 'submitting' | 'submitted' | 'skipped'
  reason: string
  job_id: string | null
}
export type Proposal = {
  id: string
  source_account_id: string
  source_name: string
  origin: 'manual' | 'schedule'
  state: 'open' | 'submitted' | 'dismissed' | 'expired'
  used_bytes: number | null
  total_bytes: number | null
  target_bytes: number | null
  estimated_bytes: number
  kind: 'balance' | 'archive'
  /** Index totals of the rule. They can exceed the files in this proposal. */
  matched_files: number
  matched_bytes: number
  created_at: string
  expires_at: string
  decided_at: string | null
  items?: ProposalItem[]
}
export type OwnershipRequest = {
  source_account_id: string
  destination_account_id: string
  file_ids: string[]
}
export type OwnershipPreview = {
  file_id: string
  name: string
  size_bytes: number | null
  allowed: boolean
  reason: string
  mode: 'offer' | 'direct'
}
export type Ownership = {
  id: string
  file_id: string
  name: string
  size_bytes: number | null
  source_account_id: string
  source_name: string
  destination_account_id: string
  destination_name: string
  state: 'requesting' | 'pending' | 'accepting' | 'completed' | 'canceling' | 'canceled' | 'failed'
  reason: string
  created_at: string
  updated_at: string
}

export type OwnershipResult = {
  file_id: string
  ok: boolean
  reason: string
  ownership: Ownership | null
}

/** Number inputs hold text, so an empty field must fail instead of becoming 0. */
export const wholeNumber = (label: string, min: number, max: number) =>
  z
    .string()
    .refine((value) => /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max, {
      message: `${label} must be a whole number from ${min} to ${max.toLocaleString('en-US')}`,
    })

export const PolicyFormSchema = z
  .object({
    enabled: z.boolean(),
    interval_hours: wholeNumber('Hours between checks', 6, 720),
    trigger_percent: wholeNumber('Start level', 50, 99),
    target_percent: wholeNumber('Target level', 10, 98),
    min_size_mb: wholeNumber('Minimum size', 1, 10_000_000),
    min_age_days: wholeNumber('Minimum age', 0, 3650),
    max_items: wholeNumber('Files per proposal', 1, 100),
    destination_account_ids: z.array(z.string()),
    shared_files: z.enum(['ownership', 'copy', 'skip']),
    archive: z.boolean(),
    archive_target_account_id: z.string(),
    archive_types: fileTypesField,
  })
  .refine((value) => !value.archive || value.archive_target_account_id, {
    path: ['archive_target_account_id'],
    message: 'Choose where to archive the files',
  })
  .refine((value) => Number(value.target_percent) < Number(value.trigger_percent), {
    path: ['target_percent'],
    message: 'Target level must be lower than the start level',
  })
export type PolicyForm = z.infer<typeof PolicyFormSchema>

export const policyForm = (policy: BalancePolicyBody): PolicyForm => ({
  enabled: policy.enabled,
  interval_hours: String(policy.interval_hours),
  trigger_percent: String(policy.trigger_percent),
  target_percent: String(policy.target_percent),
  min_size_mb: String(Math.max(1, Math.round(policy.min_size_bytes / MIB))),
  min_age_days: String(policy.min_age_days),
  max_items: String(policy.max_items),
  destination_account_ids: policy.destination_account_ids,
  shared_files: policy.shared_files,
  archive: policy.archive_target_account_id !== null,
  archive_target_account_id: policy.archive_target_account_id ?? '',
  archive_types: policy.archive_types.join(', '),
})

export const policyBody = (form: PolicyForm): BalancePolicyBody => ({
  enabled: form.enabled,
  interval_hours: Number(form.interval_hours),
  trigger_percent: Number(form.trigger_percent),
  target_percent: Number(form.target_percent),
  min_size_bytes: Number(form.min_size_mb) * MIB,
  min_age_days: Number(form.min_age_days),
  max_items: Number(form.max_items),
  destination_account_ids: form.destination_account_ids,
  shared_files: form.shared_files,
  archive_target_account_id: form.archive ? form.archive_target_account_id : null,
  archive_types: form.archive ? parseFileTypes(form.archive_types) : [],
})
