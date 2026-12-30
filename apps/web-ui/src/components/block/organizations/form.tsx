import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { Input } from '@cloudrive/shared/ui'
import { IconPlus } from '@tabler/icons-react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import z from 'zod'

import type { Models } from '@/lib/api/models'

import {
  type CreateOrganizationDto,
  CreateOrganizationSchema,
  UpdateOrganizationSchema,
} from '@/lib/api/dtos/organization/schema'
import { queries } from '@/lib/api/queries'

import { nextSlug } from '../common/name-slug'
import SettingsFormDialog, { control, DialogField } from '../common/settings-form-dialog'

const editSchema = UpdateOrganizationSchema.extend({ slug: z.string() })

type DialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function AddOrganizationForm({ open, onOpenChange }: DialogProps) {
  const create = useMutation(queries.organizations.create())
  return (
    open && (
      <OrganizationForm
        pending={create.isPending}
        save={create.mutateAsync}
        close={() => onOpenChange(false)}
      />
    )
  )
}

export function EditOrganizationForm({
  open,
  onOpenChange,
  record,
}: DialogProps & { record: Models.Organization }) {
  const update = useMutation(queries.organizations.update(record.id))
  return (
    open && (
      <OrganizationForm
        key={record.id}
        record={record}
        pending={update.isPending}
        save={({ name, logo }) => update.mutateAsync({ name, logo })}
        close={() => onOpenChange(false)}
      />
    )
  )
}

function OrganizationForm({
  record,
  pending,
  save,
  close,
}: {
  record?: Models.Organization
  pending: boolean
  save: (data: CreateOrganizationDto) => Promise<unknown>
  close: () => void
}) {
  const form = useAppForm({
    defaultValues: { name: record?.name ?? '', slug: record?.slug ?? '', logo: record?.logo ?? '' },
    validators: { onSubmit: record ? editSchema : CreateOrganizationSchema },
    onSubmit: async ({ value }) => {
      try {
        await save({ ...value, name: value.name.trim(), logo: value.logo.trim() })
        toast.success(record ? 'Organization saved' : 'Organization created')
        close()
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })

  return (
    <form.Subscribe
      selector={({ values }) =>
        !!record && values.name.trim() === record.name && values.logo.trim() === (record.logo ?? '')
      }
    >
      {(unchanged) => (
        <SettingsFormDialog
          disabled={unchanged}
          title={record ? 'Edit organization' : 'New organization'}
          description={
            record
              ? 'Update the name and logo shown across your workspaces. The slug stays the same.'
              : 'Create an organization to manage workspaces, members and storage.'
          }
          submit={
            record ? (
              'Save changes'
            ) : (
              <>
                <IconPlus />
                Create organization
              </>
            )
          }
          busy={record ? 'Saving…' : 'Creating…'}
          pending={pending}
          close={close}
          onSubmit={form.handleSubmit}
        >
          {(['name', 'slug', 'logo'] as const).map((key) => (
            <form.Field key={key} name={key}>
              {(field) => {
                const id = 'organization-' + key
                const errors = field.state.meta.errors
                return (
                  <DialogField
                    id={id}
                    label={{ name: 'Organization name', slug: 'Slug', logo: 'Logo URL' }[key]}
                    optional={key === 'logo'}
                    errors={errors}
                  >
                    <Input
                      id={id}
                      required={key !== 'logo'}
                      readOnly={!!record && key === 'slug'}
                      placeholder={{ name: 'Acme Inc.', slug: 'acme-inc', logo: 'https://…' }[key]}
                      className={control + ' h-[46px]'}
                      value={field.state.value}
                      aria-invalid={!!errors.length}
                      aria-describedby={errors.length ? id + '-error' : undefined}
                      onBlur={field.handleBlur}
                      onChange={(e) => {
                        const value = key === 'name' ? e.target.value.trimStart() : e.target.value
                        if (!record && key === 'name') {
                          form.setFieldValue(
                            'slug',
                            nextSlug(field.state.value, form.getFieldValue('slug'), value)
                          )
                        }
                        field.handleChange(value)
                      }}
                    />
                  </DialogField>
                )
              }}
            </form.Field>
          ))}
        </SettingsFormDialog>
      )}
    </form.Subscribe>
  )
}
