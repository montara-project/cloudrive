import { SimpleAlertScrollableDialogForm } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { toast } from 'sonner'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import { PoolItemNameSchema } from '@/lib/api/dtos/pools'

import { DriveDestinationPicker, type Target } from './drive-destination-picker'

type Props = {
  entry: DriveEntry
  /** Saves the change. The dialog stays open when the answer is false. */
  save: (destination: string) => Promise<boolean>
  close: () => void
}

export function DriveRenameDialog({ entry, save, close }: Props) {
  const form = useAppForm({
    defaultValues: { name: entry.name },
    validators: { onSubmit: PoolItemNameSchema },
    onSubmit: async ({ value }) => {
      const name = value.name.trim()
      if (name === entry.name || (await save(name))) close()
    },
  })
  return (
    <form.Subscribe selector={(state) => state.isSubmitting}>
      {(saving) => (
        <SimpleAlertScrollableDialogForm
          open
          onOpenChange={(open) => !open && !saving && close()}
          onSubmit={(e) => {
            e.preventDefault()
            void form.handleSubmit()
          }}
          title={`Rename ${entry.type}`}
          confirmText="Rename"
          loading={saving}
          size="sm"
        >
          <form.AppField
            name="name"
            children={(field) => (
              <field.TextField
                label="New name"
                asterisk
                maxLength={255}
                autoComplete="off"
                autoFocus
                disabled={saving}
              />
            )}
          />
        </SimpleAlertScrollableDialogForm>
      )}
    </form.Subscribe>
  )
}

export function DriveMoveDialog({
  wsId,
  target,
  prefix,
  entry,
  save,
  close,
}: Props & { wsId: string; target: Target; prefix: string }) {
  return (
    <DriveDestinationPicker
      wsId={wsId}
      targets={[target]}
      files={[]}
      initial={{ account: target.id, prefix }}
      task={{
        title: `Move “${entry.name}”`,
        description: 'Open the folder to move it to, or use the root.',
        confirm: 'Move here',
        busy: 'Moving…',
      }}
      close={close}
      confirm={async (_, path) => {
        if (path === prefix) return void toast.error('It is already in this folder.')
        if (entry.type === 'folder' && path.startsWith(prefix + entry.name + '/'))
          return void toast.error('A folder cannot be moved into itself.')
        if (await save(path.replace(/\/$/, ''))) close()
      }}
    />
  )
}
