import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { Input } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { UpdateWorkspaceSchema } from '@/lib/api/dtos/workspace/schema'
import { queries } from '@/lib/api/queries'

import SettingsFormDialog, { control, DialogField } from '../common/settings-form-dialog'
import { WorkspaceForm } from '../workspaces/form'

export { primary } from '../common/settings-form-dialog'

export function NewWorkspace({
  orgId,
  organization,
  close,
  created,
}: {
  orgId: string
  organization: string
  close: () => void
  created: (id: string) => void
}) {
  const mutation = useMutation(queries.workspaces.createWithAdmin(orgId))
  return (
    <WorkspaceForm
      organization={organization}
      close={close}
      pending={mutation.isPending}
      save={async (value) => {
        const result = await mutation.mutateAsync(value)
        created(result.workspace.id)
        if (!result.added)
          toast.warning(
            'Workspace created, but your admin membership could not be added. Use Add member to try again.'
          )
      }}
    />
  )
}

const renameSchema = UpdateWorkspaceSchema.pick({ name: true })

export function RenameWorkspace({
  workspace,
  close,
}: {
  workspace: Models.Workspace
  close: () => void
}) {
  const update = useMutation(queries.workspaces.update(workspace.id))
  const form = useAppForm({
    defaultValues: { name: workspace.name },
    validators: { onSubmit: renameSchema },
    onSubmit: async ({ value }) => {
      try {
        await update.mutateAsync({
          name: value.name.trim(),
          slug: workspace.slug,
          description: workspace.description ?? '',
        })
        toast.success('Workspace renamed')
        close()
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  return (
    <form.Field name="name">
      {(field) => {
        const { value, meta } = field.state
        return (
          <SettingsFormDialog
            title="Rename workspace"
            description="The new name will appear everywhere you use this workspace."
            submit="Rename"
            busy="Renaming…"
            pending={update.isPending}
            disabled={value.trim() === workspace.name}
            close={close}
            onSubmit={form.handleSubmit}
          >
            <DialogField id="workspace-name" label="Workspace name" errors={meta.errors}>
              <Input
                id="workspace-name"
                required
                className={control + ' h-[46px]'}
                value={value}
                aria-invalid={!!meta.errors.length}
                aria-describedby={meta.errors.length ? 'workspace-name-error' : undefined}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value.trimStart())}
              />
            </DialogField>
          </SettingsFormDialog>
        )
      }}
    </form.Field>
  )
}
