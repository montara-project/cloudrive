import { useAppForm } from '@cloudrive/shared/hooks'
import {
  Button,
  Input,
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@cloudrive/shared/ui'
import { IconMail } from '@tabler/icons-react'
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

export function roles703(drive: boolean, owner: boolean) {
  return [
    'reader',
    'commenter',
    'writer',
    ...(drive ? ['fileOrganizer', ...(owner ? ['organizer'] : [])] : []),
  ]
}

export function Role703({
  drive,
  owner,
  invite = false,
  label,
  submit,
}: {
  drive: boolean
  owner: boolean
  invite?: boolean
  label: string
  submit: (role: string, email: string) => void
}) {
  const form = useAppForm({
    defaultValues: { email: '', role: 'reader' },
    onSubmit: ({ value }) => submit(value.role, value.email.trim()),
  })
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void form.handleSubmit()
      }}
    >
      {invite && (
        <>
          <h4 className="basis-full font-extrabold text-[15px] mb-1">Invite by email</h4>
          <form.AppField name="email">
            {(field) => (
              <div className="relative flex-1 min-w-32 max-sm:basis-full">
                <IconMail className="pointer-events-none absolute top-1/2 -translate-y-1/2 left-3 size-4 text-muted-foreground" />
                <Input
                  type="email"
                  required
                  aria-label="Email address"
                  placeholder="Email address"
                  className="w-full pl-9 border-border rounded-[10px] h-10 shadow-none max-md:h-11"
                  value={field.state.value}
                  onChange={(e) => field.handleChange(e.target.value)}
                  onBlur={field.handleBlur}
                />
              </div>
            )}
          </form.AppField>
        </>
      )}
      <form.AppField name="role">
        {(field) => (
          <Select value={field.state.value} onValueChange={field.handleChange}>
            <SelectTrigger
              aria-label={label + ' role'}
              className="w-auto max-w-full border-border h-10 rounded-[10px] shadow-none font-bold max-md:h-11"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {roles703(drive, owner).map((role) => (
                <SelectItem key={role} value={role}>
                  {role703(role, drive)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </form.AppField>
      <form.Subscribe selector={(s) => s.values.email}>
        {(email) => (
          <Button
            className="h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white shadow-none hover:bg-[#0069BF] disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100 sm:h-[42px]"
            type="submit"
            disabled={invite && !email.trim()}
          >
            {label}
          </Button>
        )}
      </form.Subscribe>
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
      <Button
        variant="outline"
        type="submit"
        className="h-11 rounded-full border-border px-5 font-bold shadow-none sm:h-[42px]"
      >
        {label}
      </Button>
    </form>
  )
}
