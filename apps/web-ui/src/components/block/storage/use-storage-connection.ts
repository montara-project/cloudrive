import { toastAxiosError } from '@cloudrive/shared/lib'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import z from 'zod'

import { ConnectStorageAccountSchema } from '@/lib/api/dtos/storage-account/schema'
import { queries } from '@/lib/api/queries'

import { providerGuide } from './provider-guides'
import { confirmSource } from './storage-source'

export type ConnectFormValues = z.input<typeof ConnectStorageAccountSchema>

export function useStorageConnection() {
  const client = useQueryClient()
  const providers = useQuery(queries.providers.list({ offset: 0, limit: 100 }))
  const mutation = useMutation(queries.storageAccounts.connect())
  const authorize = useMutation(queries.storageAccounts.authorizeOAuth())

  const available = (providers.data?.data ?? []).filter(
    (p) => p.is_active && !p.connect_restricted && providerGuide(p.slug)
  )

  async function connect(value: ConnectFormValues, brand: string) {
    try {
      const provider = available.find((p) => p.id === value.provider_id)
      if (!provider || (provider.auth_type === 'oauth2' && !provider.oauth?.configured)) return

      // Validation is conditional: OAuth providers never fill the
      // credentials form, so the full schema (which requires it) cannot
      // run for them — only the workspace + provider pair is needed.
      if (provider.auth_type === 'oauth2') {
        const dto = ConnectStorageAccountSchema.pick({
          workspace_id: true,
          provider_id: true,
        }).parse(value)

        // The server-hosted authorization-code flow mints and seals the
        // credentials. The browser leaves for the consent screen; the
        // server callback returns to /storage.
        await authorize.mutateAsync({ providerSlug: provider.slug, wsId: dto.workspace_id })
        return true
      }

      if (provider.protocol === 'local') {
        value = {
          ...value,
          credentials: JSON.stringify({ subfolder: value.external_account_id }),
          account_email: '',
          settings: '',
        }
      }
      const dto = ConnectStorageAccountSchema.parse(value)
      if (
        !(await confirmSource((confirm_duplicate) =>
          mutation.mutateAsync({
            confirm_duplicate,
            workspace_id: dto.workspace_id,
            provider_id: dto.provider_id,
            display_name: dto.display_name,
            external_account_id: dto.external_account_id,
            credentials: dto.credentials,
            ...(dto.account_email ? { account_email: dto.account_email } : {}),
            ...(provider.protocol === 's3_compatible'
              ? { settings: { ...dto.settings, brand } }
              : dto.settings
                ? { settings: dto.settings }
                : {}),
          })
        ))
      )
        return
      void client.invalidateQueries({
        queryKey: ['manager', dto.workspace_id],
      })
      void client.invalidateQueries({ queryKey: ['drive', dto.workspace_id] })
      return true
    } catch (error) {
      if (error instanceof z.ZodError) toast.error(error.issues[0].message)
      else toastAxiosError(error)
    }
  }
  return { providers, available, connect, busy: mutation.isPending || authorize.isPending }
}
