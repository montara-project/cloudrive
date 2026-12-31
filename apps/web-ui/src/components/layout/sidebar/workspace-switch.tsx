import { cn } from '@cloudrive/shared/lib'
import {
  BusyLabel,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@cloudrive/shared/ui'
import { Link } from '@tanstack/react-router'
import { Check, ChevronDown, ChevronsUpDown, Layers, LayoutGrid, Plus } from 'lucide-react'
import { useQueryState } from 'nuqs'
import { useRef, useState } from 'react'

import { AddOrganizationForm } from '@/components/block/organizations/form'
import { AddWorkspaceForm } from '@/components/block/workspaces/form'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

const colors = [
  'bg-[#D9EBFF] text-primary dark:bg-blue-950',
  'bg-[#E0F5EE] text-[#08795F] dark:bg-emerald-950 dark:text-emerald-300',
  'bg-[#F0EAFE] text-[#7650C4] dark:bg-violet-950 dark:text-violet-300',
  'bg-[#ECF1F8] text-muted-foreground dark:bg-slate-800',
]
const action =
  'flex min-h-[42px] w-full cursor-pointer items-center gap-4 rounded-lg px-[17px] text-[14.5px] font-bold hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:opacity-50 pointer-coarse:min-h-11'

export default function WorkspaceSelect({ mobile = false }: { mobile?: boolean } = {}) {
  const {
    organizations,
    selectOrganization,
    organization,
    orgId,
    workspace,
    workspaces,
    isLoading,
    selectWorkspace,
  } = useWorkspaceContext()
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const [adding, setAdding] = useState<'workspace' | 'organization' | null>(null)
  function closeForm() {
    setAdding(null)
    requestAnimationFrame(() => trigger.current?.focus())
  }
  const [, setAccount] = useQueryState('account')
  const [, setPrefix] = useQueryState('prefix')
  const resetDrive = () => {
    setAccount(null)
    setPrefix(null)
  }
  const chooseWorkspace = (id: string) => {
    setOpen(false)
    if (id !== workspace?.id) resetDrive()
    selectWorkspace(id)
  }

  const label = isLoading ? (
    <BusyLabel>Loading...</BusyLabel>
  ) : (
    (workspace?.name ?? (orgId ? 'No workspace' : 'No organization'))
  )

  return (
    <Popover open={open} onOpenChange={setOpen} modal={mobile}>
      <PopoverTrigger asChild ref={trigger}>
        {mobile ? (
          <button
            type="button"
            aria-label="Workspace menu"
            className="flex h-11 w-full cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 text-left font-nunito text-sm font-bold text-foreground transition-colors hover:bg-accent"
          >
            <span className="flex-1 truncate">{label}</span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            aria-label="Workspace menu"
            className="flex h-[52px] w-full cursor-pointer items-center gap-[11px] rounded-[11px] border border-[#DEE6F0] bg-white px-3 text-left font-nunito transition-colors data-[state=open]:border-[#3993E0] data-[state=open]:ring-2 data-[state=open]:ring-blue-500/15 hover:border-[#C2D4E8] hover:bg-[#F5F9FF] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:border-[#243248] dark:bg-[#131B2B] dark:hover:border-[#344A68] dark:hover:bg-[#1A263B]"
          >
            <span
              aria-hidden="true"
              className="flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-[#E9F3FF] text-[#006ABF] dark:bg-[#14294A] dark:text-[#7EC0FF]"
            >
              <Layers className="size-[18px]" strokeWidth={2.1} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="truncate text-[15px] leading-[1.2] font-extrabold text-[#14243C] dark:text-[#EEF2F7]">
                {label}
              </span>
              <span className="truncate text-[12px] leading-[1.25] font-semibold text-[#536881] dark:text-[#9FB0C9]">
                Workspace
              </span>
            </span>
            <ChevronsUpDown
              className="size-4 shrink-0 text-[#536881] dark:text-[#9FB0C9]"
              aria-hidden="true"
            />
          </button>
        )}
      </PopoverTrigger>

      <PopoverContent
        aria-label="Switch workspace"
        className="dashboard-menu flex max-h-(--radix-popover-content-available-height) w-[298px] max-w-[calc(100vw-1rem)] flex-col gap-0.5 overflow-y-auto p-[7px]"
        align={mobile ? 'end' : 'start'}
        alignOffset={mobile ? 0 : -4}
        sideOffset={6}
        collisionPadding={8}
        onCloseAutoFocus={(event) => {
          if (adding) event.preventDefault()
        }}
      >
        <div className="flex min-h-[41px] shrink-0 items-center justify-between gap-2 px-[11px] text-sm font-extrabold">
          <span className="wrap-anywhere">
            {organization ? `Workspaces in ${organization.name}` : 'Workspaces'}
          </span>
          <span className="rounded-[7px] bg-[#EFF4FA] px-2 text-[13px] leading-[22px] text-muted-foreground dark:bg-muted">
            {workspaces.length}
          </span>
        </div>
        <Command
          label="Workspaces"
          defaultValue={workspace?.id}
          filter={(_, search, keywords) =>
            keywords?.some((word) => word.toLowerCase().includes(search.trim().toLowerCase()))
              ? 1
              : 0
          }
          className="h-auto shrink-0 text-foreground [&_[cmdk-input-wrapper]]:mx-[5px] [&_[cmdk-input-wrapper]]:mt-0.5 [&_[cmdk-input-wrapper]]:mb-2.5 [&_[cmdk-input-wrapper]]:rounded-[9px] [&_[cmdk-input-wrapper]]:border [&_[cmdk-input-wrapper]]:text-muted-foreground [&_[cmdk-input-wrapper]_svg]:opacity-100 [&_[cmdk-input-wrapper]:focus-within]:border-primary"
        >
          <CommandInput
            placeholder="Search workspaces"
            className="h-9 font-semibold pointer-coarse:h-11"
          />
          <CommandList className="max-h-[min(320px,44dvh)]">
            <CommandEmpty className="px-3 py-4 text-sm font-semibold text-muted-foreground">
              {isLoading ? (
                <BusyLabel>Loading…</BusyLabel>
              ) : !orgId ? (
                'Create an organization first.'
              ) : workspaces.length ? (
                'No matching workspaces.'
              ) : (
                'No workspace in this organization yet.'
              )}
            </CommandEmpty>
            {workspaces.map((item, index) => {
              const current = item.id === workspace?.id
              return (
                <CommandItem
                  key={item.id}
                  value={item.id}
                  keywords={[item.name, item.slug]}
                  onSelect={chooseWorkspace}
                  aria-current={current || undefined}
                  className={cn(
                    'min-h-[57px] cursor-pointer gap-3 rounded-[9px] px-3 not-last:mb-0.5 [&_svg]:size-[18px] [&_svg]:opacity-100!',
                    current &&
                      'bg-[#EAF4FF] text-primary data-[selected=true]:bg-[#EAF4FF] dark:bg-blue-950 dark:data-[selected=true]:bg-blue-950'
                  )}
                >
                  <span
                    className={cn(
                      'grid size-8 shrink-0 place-items-center rounded-lg',
                      colors[current ? 0 : index % colors.length]
                    )}
                  >
                    <Layers aria-hidden="true" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col leading-[1.4] wrap-anywhere">
                    <span className="text-[15px] font-extrabold">{item.name}</span>
                    <span className="text-[12.5px] font-semibold text-muted-foreground">
                      {item.slug}
                    </span>
                  </span>
                  {current && <Check aria-hidden="true" />}
                </CommandItem>
              )
            })}
          </CommandList>
        </Command>
        <hr className="my-1.5 border-border" />
        <button
          type="button"
          className={action}
          disabled={!orgId}
          onClick={() => {
            setOpen(false)
            setAdding('workspace')
          }}
        >
          <Plus className="size-[18px] text-muted-foreground" />
          New workspace
        </button>
        <Link className={action} to="/settings/workspaces" onClick={() => setOpen(false)}>
          <LayoutGrid className="size-[18px] text-muted-foreground" />
          Manage workspaces
        </Link>
        {mobile && (
          <>
            <hr className="my-1.5 border-border" />
            <h3 className="px-3 py-2 text-sm font-extrabold">Organizations</h3>
            {organizations.map((org) => (
              <button
                type="button"
                key={org.id}
                className={action}
                aria-current={org.id === orgId || undefined}
                onClick={() => {
                  setOpen(false)
                  if (org.id !== orgId) {
                    resetDrive()
                    selectOrganization(org.id)
                  }
                }}
              >
                <span className="flex-1 text-left wrap-anywhere">{org.name}</span>
                {org.id === orgId && <Check className="size-4" />}
              </button>
            ))}
            <button
              type="button"
              className={action}
              onClick={() => {
                setOpen(false)
                setAdding('organization')
              }}
            >
              <Plus className="size-[18px]" />
              Add organization
            </button>
          </>
        )}
      </PopoverContent>
      {mobile && <AddOrganizationForm open={adding === 'organization'} onOpenChange={closeForm} />}

      {orgId && (
        <AddWorkspaceForm
          orgId={orgId}
          organization={organization?.name}
          open={adding === 'workspace'}
          onOpenChange={closeForm}
          onCreated={(ws) => {
            chooseWorkspace(ws.id)
          }}
        />
      )}
    </Popover>
  )
}
