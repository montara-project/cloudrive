import { SimpleAlertScrollableDialogForm } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { axiosErrorMessage } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { IconUserPlus } from '@tabler/icons-react'
import { useStore } from '@tanstack/react-form'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Pool } from '@/lib/api/models/pools'

import { usePoolMutations } from '@/lib/api/queries/pools'

import { useGoogleAccounts } from '../drive/google-accounts'
import { Choice } from '../drive/shared-controls'
import { accountLabel } from './pool-model'
import { poolOutline } from './pool-parts'

type Props = { wsId: string; pool: Pool }

export function PoolShare({ wsId, pool }: Props) {
  const [open, setOpen] = useState(false)
  if (pool.members.length >= 50)
    return <span className="text-sm text-muted-foreground">50-account limit reached</span>
  return (
    <>
      <Button variant="outline" className={poolOutline} onClick={() => setOpen(true)}>
        <IconUserPlus />
        Share &amp; add account
      </Button>
      {open && <ShareDialog wsId={wsId} pool={pool} close={() => setOpen(false)} />}
    </>
  )
}

function ShareDialog({ wsId, pool, close }: Props & { close: () => void }) {
  const google = useGoogleAccounts(wsId)
  const { share } = usePoolMutations(wsId, pool.id)
  const options = new Map<string, string>()
  for (const a of google.accounts) {
    const email = a.account_email?.trim()
    const root = a.settings?.root_folder_id
    if (
      !email ||
      (root && root !== 'root') ||
      pool.members.some(
        (m) => m.account_id === a.id || m.email?.toLowerCase() === email.toLowerCase()
      )
    )
      continue
    options.set(a.id, accountLabel({ display_name: a.display_name, email }))
  }
  const form = useAppForm({
    defaultValues: { account: '' },
    onSubmit: async ({ value }) => {
      const label = options.get(value.account)
      if (!label || share.isPending || google.failed) return
      try {
        await share.mutateAsync(value.account)
        toast.success(`Added ${label} to ${pool.name}`)
        close()
      } catch (error) {
        toast.error(`Could not add ${label}`, { description: axiosErrorMessage(error) })
      }
    },
  })
  const account = useStore(form.store, (s) => s.values.account)
  return (
    <SimpleAlertScrollableDialogForm
      open
      onOpenChange={(next) => {
        if (!next && !share.isPending) close()
      }}
      title="Share & add account"
      description={`Grant Editor access to “${pool.folder_name}” and its contents without sending an email. Removing the account from this pool later keeps its Google Drive access.`}
      confirmText="Share & add"
      size="md"
      loading={share.isPending}
      disabled={!options.has(account) || google.failed}
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      {google.loading ? (
        <BusyLabel>Loading Google accounts…</BusyLabel>
      ) : google.failed ? (
        <p role="alert">Could not load Google accounts. Reopen this dialog to retry.</p>
      ) : !options.size ? (
        <p>
          Connect another Google Drive account with a known email and the default My Drive root.
        </p>
      ) : (
        <>
          {!share.isPending && (
            <form.Field
              name="account"
              children={(field) => (
                <Choice
                  label="Choose a Google account"
                  icon={IconUserPlus}
                  options={options}
                  value={field.state.value}
                  change={field.handleChange}
                />
              )}
            />
          )}
          {options.has(account) && (
            <p className="text-sm wrap-anywhere">
              Share with <strong>{options.get(account)}</strong>
            </p>
          )}
        </>
      )}
    </SimpleAlertScrollableDialogForm>
  )
}
