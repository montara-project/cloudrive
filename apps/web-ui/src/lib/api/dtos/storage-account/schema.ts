import { requiredString } from '@cloudrive/shared/lib'
import z from 'zod'

const jsonObject = (attribute: string, optional = false) => {
  const base = z
    .string()
    .refine((value) => {
      if (!value.trim()) return optional
      try {
        const parsed = JSON.parse(value)
        return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      } catch {
        return false
      }
    }, `${attribute} must be a valid JSON object`)
    .transform((value) => (value.trim() ? JSON.parse(value) : undefined))
    .refine((value) => {
      const keys =
        attribute === 'settings' ? ['region'] : ['endpoint', 'bucket', 'region', 'host', 'share']
      return !keys.some(
        (key) => typeof value?.[key] === 'string' && value[key].startsWith('REPLACE_')
      )
    }, 'Replace every REPLACE_ example with your own value before saving.')

  return optional ? base.optional() : base
}

export const ConnectStorageAccountSchema = z.object({
  workspace_id: requiredString('workspace'),
  provider_id: requiredString('provider'),
  display_name: requiredString('display name'),
  account_email: z.string().optional(),
  external_account_id: requiredString('external account id'),
  credentials: jsonObject('credentials'),
  settings: jsonObject('settings', true),
})

export const UpdateStorageAccountSchema = z.object({
  display_name: requiredString('display name'),
  settings: jsonObject('settings', true),
  credentials: jsonObject('credentials', true),
  status: z.enum(['pending_auth', 'active', 'expired', 'revoked', 'error']),
})

export const RotateStorageAccountCredentialsSchema = z.object({
  credentials: jsonObject('credentials'),
})

// Same validation and payload pieces as Connect, minus the labels that
// only a saved account needs.
export const TestStorageConnectionSchema = ConnectStorageAccountSchema.pick({
  workspace_id: true,
  provider_id: true,
  credentials: true,
  settings: true,
})

export type ConnectStorageAccountDto = z.infer<typeof ConnectStorageAccountSchema>
export type TestStorageConnectionDto = z.infer<typeof TestStorageConnectionSchema>
export type UpdateStorageAccountDto = z.infer<typeof UpdateStorageAccountSchema>
export type RotateStorageAccountCredentialsDto = z.infer<
  typeof RotateStorageAccountCredentialsSchema
>
