import { useAppForm } from '@cloudrive/shared/hooks'
import { Button } from '@cloudrive/shared/ui'
import { useId } from 'react'
const labels: Record<string, string> = {
  reader: 'Viewer',
  commenter: 'Commenter',
  writer: 'Editor',
  fileOrganizer: 'Content manager',
  organizer: 'Manager',
  owner: 'Owner',
}
export function role703(role: string, drive: boolean) {
  return drive && role === 'writer' ? 'Contributor' : (labels[role] ?? role)
}

export function Role703({
  drive,
  owner,
  initial,
  invite = false,
  label,
  submit,
}: {
  drive: boolean
  owner: boolean
  initial?: string
  invite?: boolean
  label: string
  submit: (role: string, email: string) => void
}) {
  const roleId = useId()
  const roles = [
    'reader',
    'commenter',
    'writer',
    ...(drive ? ['fileOrganizer', ...(owner ? ['organizer'] : [])] : []),
  ]
  const form = useAppForm({
    defaultValues: { email: '', [roleId]: initial ?? 'reader' },
    onSubmit: ({ value }) => submit(value[roleId]!, value.email.trim()),
  })
  return (
    <form
      className="flex flex-wrap gap-2 items-end"
      onSubmit={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void form.handleSubmit()
      }}
    >
      {invite && (
        <div className="min-w-0 basis-44 grow">
          <form.AppField name="email">
            {(field) => <field.TextField label="Email" type="email" required />}
          </form.AppField>
        </div>
      )}
      <div className="min-w-0 basis-36 grow">
        <form.AppField name={roleId}>
          {(field) => (
            <field.SelectField
              label="Role"
              options={roles.map((value) => ({ value, label: role703(value, drive) }))}
            />
          )}
        </form.AppField>
      </div>
      <Button type="submit" variant="outline">
        {label}
      </Button>
    </form>
  )
}

export function Name703({
  label,
  initial = '',
  submit,
}: {
  label: string
  initial?: string
  submit: (name: string) => void
}) {
  const nameId = useId()
  const form = useAppForm({
    defaultValues: { [nameId]: initial },
    onSubmit: ({ value }) => {
      if (value[nameId]!.trim()) submit(value[nameId]!.trim())
    },
  })
  return (
    <form
      className="flex flex-wrap gap-2 items-end"
      onSubmit={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void form.handleSubmit()
      }}
    >
      <div className="min-w-0 grow basis-40">
        <form.AppField name={nameId}>
          {(field) => <field.TextField label={label + ' name'} required />}
        </form.AppField>
      </div>
      <Button variant="outline" type="submit">
        {label}
      </Button>
    </form>
  )
}
