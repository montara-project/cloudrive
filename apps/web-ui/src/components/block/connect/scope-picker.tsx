import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@cloudrive/shared/ui'

import type { WorkspaceContext } from '@/hooks/use-workspace-context'

/** Shown only to users who have a choice to make. */
export function ScopePicker(scope: WorkspaceContext) {
  return (
    <>
      <Picker
        label="Organization"
        value={scope.orgId}
        options={scope.organizations}
        onChange={scope.selectOrganization}
      />
      <Picker
        label="Workspace"
        value={scope.wsId}
        options={scope.workspaces}
        onChange={scope.selectWorkspace}
      />
    </>
  )
}

type PickerProps = {
  label: string
  value: string
  options: { id: string; name: string }[]
  onChange: (id: string) => void
}

function Picker({ label, value, options, onChange }: PickerProps) {
  if (options.length < 2) return null
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-bold">{label}</span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={label} className="h-11 w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.id} value={option.id}>
              {option.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
