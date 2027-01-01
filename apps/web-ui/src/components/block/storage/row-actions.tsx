import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { toastAxiosError } from '@cloudrive/shared/lib'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@cloudrive/shared/ui'
import {
  IconDotsVertical,
  IconChartPie,
  IconPencil,
  IconPlugOff,
  IconRefresh,
} from '@tabler/icons-react'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { EditStorageAccountForm } from '@/components/block/storage/form'
import { queries } from '@/lib/api/queries'

import { supportsUsage } from './usage'

type Selection = {
  account: Models.StorageAccount
  label: string
  provider?: Models.Provider
  action: 'edit' | 'disconnect'
}
export function useRowActions(wsId: string, refresh: (id: string) => void) {
  const [selected, select] = useState<Selection>()
  const [opener, setOpener] = useState<HTMLElement | null>(null)
  const disconnect = useMutation(queries.storageAccounts.disconnect(wsId))
  const renew = useMutation(queries.storageAccounts.refreshOAuth(wsId))
  const close = () => select(undefined)
  const account = selected?.account
  return {
    menu: (account: Models.StorageAccount, label: string, provider?: Models.Provider) => (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Account actions"
            onPointerDown={(e) => setOpener(e.currentTarget)}
            onKeyDown={(e) => setOpener(e.currentTarget)}
            className="core-action flex shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground aria-expanded:bg-primary/10 aria-expanded:text-primary"
          >
            <IconDotsVertical className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-[228px] rounded-[14px] p-1.5 font-nunito [&_[role=menuitem]:focus]:bg-primary/10 [&_[role=menuitem]]:min-h-10 [&_[role=menuitem]]:font-bold"
        >
          <DropdownMenuItem
            disabled={!provider || provider.connect_restricted}
            onClick={() => select({ account, label, provider, action: 'edit' })}
          >
            <IconPencil /> Edit account
          </DropdownMenuItem>
          {provider?.auth_type === 'oauth2' && (
            <DropdownMenuItem
              onClick={() =>
                renew.mutate(account.id, {
                  onSuccess: () => toast.success('Tokens renewed'),
                  onError: (error) => toastAxiosError(error),
                })
              }
            >
              <IconRefresh /> Renew tokens
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            disabled={account.status !== 'active' || !supportsUsage(provider)}
            onClick={() => refresh(account.id)}
          >
            <IconChartPie /> Refresh usage
          </DropdownMenuItem>
          <DropdownMenuSeparator className="-mx-1.5" />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => select({ account, label, action: 'disconnect' })}
          >
            <IconPlugOff /> Disconnect
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ),
    dialogs: (
      <>
        {account && (
          <SimpleAlertDialog
            title="Disconnect storage account"
            description={`Disconnect "${selected?.label}"? Buckets backed by this account will stop working.`}
            open={selected?.action === 'disconnect'}
            onOpenChange={close}
            onConfirm={async () => {
              try {
                await disconnect.mutateAsync(account.id)
                toast.success('Storage account disconnected')
                close()
              } catch (error) {
                toastAxiosError(error)
              }
            }}
            confirmText="Disconnect"
            variant="destructive"
          />
        )}
        {selected?.action === 'edit' && selected.provider && (
          <EditStorageAccountForm
            wsId={wsId}
            open
            opener={opener}
            onOpenChange={close}
            record={selected.account}
            provider={selected.provider}
          />
        )}
      </>
    ),
  }
}
