import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { Input, Textarea } from '@cloudrive/shared/ui'
import { IconPlus } from '@tabler/icons-react'
import { useMutation } from '@tanstack/react-query'

import type { Models } from '@/lib/api/models'

import {
  type CreateWorkspaceDto,
  CreateWorkspaceSchema,
  UpdateWorkspaceSchema,
} from '@/lib/api/dtos/workspace/schema'
import { queries } from '@/lib/api/queries'

import { nextSlug } from '../common/name-slug'
import SettingsFormDialog, { control, DialogField } from '../common/settings-form-dialog'

type DialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

type AddWorkspaceFormProps = DialogProps & {
  orgId: string
  organization?: string
  onCreated?: (workspace: Models.Workspace) => void
}

export function AddWorkspaceForm({
  open,
  onOpenChange,
  orgId,
  organization,
  onCreated,
}: AddWorkspaceFormProps) {
  const mutation = useMutation(queries.workspaces.create(orgId))
  return (
    open && (
      <WorkspaceForm
        key={orgId}
        organization={organization}
        close={() => onOpenChange(false)}
        pending={mutation.isPending}
        save={async (value) => {
          const res = await mutation.mutateAsync(value)
          if (res.data) onCreated?.(res.data)
        }}
      />
    )
  )
}

export function EditWorkspaceForm({
  open,
  onOpenChange,
  record,
}: DialogProps & { record: Models.Workspace }) {
  const mutation = useMutation(queries.workspaces.update(record.id))
  return (
    open && (
      <WorkspaceForm
        key={record.id}
        record={record}
        close={() => onOpenChange(false)}
        pending={mutation.isPending}
        save={mutation.mutateAsync}
      />
    )
  )
}

export function WorkspaceForm({
  record,
  organization,
  pending,
  close,
  save,
}: {
  record?: Models.Workspace
  organization?: string
  pending: boolean
  close: () => void
  save: (value: CreateWorkspaceDto) => Promise<unknown>
}) {
  const form = useAppForm({
    defaultValues: {
      name: record?.name ?? '',
      slug: record?.slug ?? '',
      description: record?.description ?? '',
    },
    validators: { onSubmit: record ? UpdateWorkspaceSchema : CreateWorkspaceSchema },
    onSubmit: async ({ value }) => {
      try {
        await save({ ...value, name: value.name.trim(), description: value.description.trim() })
        close()
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  return (
    <SettingsFormDialog
      title={record ? 'Edit workspace' : 'New workspace'}
      description={
        record ? (
          'Update the workspace name, slug and description.'
        ) : (
          <>
            Create a workspace in {organization || 'this organization'} for a separate set of
            people, storage accounts and S3 access keys.
          </>
        )
      }
      submit={
        record ? (
          'Save changes'
        ) : (
          <>
            <IconPlus />
            Create workspace
          </>
        )
      }
      busy={record ? 'Saving…' : 'Creating…'}
      pending={pending}
      close={close}
      onSubmit={form.handleSubmit}
    >
      {(['name', 'slug', 'description'] as const).map((key) => (
        <form.Field key={key} name={key}>
          {(field) => {
            const id = 'workspace-' + key
            const errors = field.state.meta.errors
            return (
              <DialogField
                id={id}
                label={{ name: 'Workspace name', slug: 'Slug', description: 'Description' }[key]}
                optional={key === 'description'}
                errors={errors}
              >
                {key === 'description' ? (
                  <Textarea
                    id={id}
                    className={control + ' min-h-[84px] py-3'}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                  />
                ) : (
                  <Input
                    id={id}
                    required
                    className={control + ' h-[46px]'}
                    value={field.state.value}
                    aria-invalid={!!errors.length}
                    aria-describedby={errors.length ? id + '-error' : undefined}
                    onBlur={field.handleBlur}
                    onChange={(e) => {
                      const value = key === 'name' ? e.target.value.trimStart() : e.target.value
                      if (key === 'name') {
                        form.setFieldValue(
                          'slug',
                          nextSlug(field.state.value, form.getFieldValue('slug'), value)
                        )
                      }
                      field.handleChange(value)
                    }}
                  />
                )}
              </DialogField>
            )
          }}
        </form.Field>
      ))}
    </SettingsFormDialog>
  )
}
