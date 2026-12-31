import { axiosErrorMessage, toastAxiosError } from '@cloudrive/shared/lib'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import z from 'zod'

import {
  ConnectStorageAccountSchema,
  TestStorageConnectionSchema,
} from '@/lib/api/dtos/storage-account/schema'
import { queries } from '@/lib/api/queries'

import { useDuplicateSourceDialog } from './duplicate-source-dialog'
import { providerGuide } from './provider-guides'
import { confirmSource } from './storage-source'

export type ConnectFormValues = z.input<typeof ConnectStorageAccountSchema>
export type TestFormValues = z.input<typeof TestStorageConnectionSchema>

export function useStorageConnection() {
  const client = useQueryClient()
  const providers = useQuery(queries.providers.list({ offset: 0, limit: 100 }))
  const mutation = useMutation(queries.storageAccounts.connect())
  const probe = useMutation(queries.storageAccounts.testConnection())
  const authorize = useMutation(queries.storageAccounts.authorizeOAuth())
  const duplicate = useDuplicateSourceDialog()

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
        }
      }
      const dto = ConnectStorageAccountSchema.parse(value)
      if (
        !(await confirmSource(
          (confirm_duplicate) =>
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
            }),
          duplicate.ask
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
  // Same schema and brand handling as connect(); returns null on success
  // or the message to show inline next to the form.
  async function testConnection(
    value: TestFormValues,
    brand: string,
    signal?: AbortSignal
  ): Promise<string | null> {
    try {
      const dto = TestStorageConnectionSchema.parse(value)
      await probe.mutateAsync({
        workspace_id: dto.workspace_id,
        provider_id: dto.provider_id,
        credentials: dto.credentials,
        settings: { ...dto.settings, brand },
        signal,
      })
      return null
    } catch (error) {
      if (signal?.aborted) return 'Testing cancelled.'
      if (error instanceof z.ZodError) return error.issues[0].message
      return axiosErrorMessage(error)
    }
  }
  return {
    providers,
    available,
    connect,
    testConnection,
    testing: probe.isPending,
    busy: mutation.isPending || authorize.isPending,
    duplicateDialog: duplicate.dialog,
  }
}
