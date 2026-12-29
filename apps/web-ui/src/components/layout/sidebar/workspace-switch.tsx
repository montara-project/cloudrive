import {
  BusyLabel,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@cloudrive/shared/ui'
import { IconPlus, IconStack2 } from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'
import { Check, ChevronDown, ChevronsUpDown, Layers, LayoutGrid } from 'lucide-react'
import { useQueryState } from 'nuqs'
import { useState } from 'react'

import { AddOrganizationForm } from '@/components/block/organizations/form'
import { AddWorkspaceForm } from '@/components/block/workspaces/form'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

/**
 * Workspace switcher in the sidebar: a two-line card on desktop showing the
 * active workspace, and a compact trigger in the mobile drawer header.
 */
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
  const [openAdd, setOpenAdd] = useState(false)
  const [addOrg, setAddOrg] = useState(false)
  const [, setAccount] = useQueryState('account')
  const [, setPrefix] = useQueryState('prefix')
  const resetDrive = () => {
    setAccount(null)
    setPrefix(null)
  }
  const chooseWorkspace = (id: string) => {
    if (mobile && id !== workspace?.id) resetDrive()
    selectWorkspace(id)
  }

  const label = isLoading ? (
    <BusyLabel>Loading...</BusyLabel>
  ) : (
    (workspace?.name ?? (orgId ? 'No workspace' : 'No organization'))
  )

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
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
            className="flex h-[52px] w-full cursor-pointer items-center gap-[11px] rounded-[11px] border border-[#DEE6F0] bg-white px-3 text-left font-nunito transition-colors hover:border-[#C2D4E8] hover:bg-[#F5F9FF] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:border-[#243248] dark:bg-[#131B2B] dark:hover:border-[#344A68] dark:hover:bg-[#1A263B]"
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
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className={
          mobile
            ? 'max-w-[92vw] rounded-xl [&_[role=menuitem]]:min-h-11'
            : 'min-w-(--radix-dropdown-menu-trigger-width) rounded-xl'
        }
        align="start"
        sideOffset={6}
      >
        <DropdownMenuLabel className="truncate text-xs text-muted-foreground">
          {organization ? `Workspaces in ${organization.name}` : 'Workspaces'}
        </DropdownMenuLabel>

        {workspaces.map((item) => (
          <DropdownMenuItem
            key={item.id}
            className="gap-2 p-2"
            onClick={() => chooseWorkspace(item.id)}
          >
            <div className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <IconStack2 className="size-3.5" />
            </div>
            <div className="grid flex-1 text-left text-sm leading-tight">
              <span className="truncate">{item.name}</span>
              <span className="truncate text-xs text-muted-foreground">{item.slug}</span>
            </div>
            {item.id === workspace?.id && <Check className="size-4 shrink-0" />}
          </DropdownMenuItem>
        ))}

        {!isLoading && orgId && workspaces.length === 0 && (
          <div className="px-2 py-3 text-xs text-muted-foreground">
            No workspace in this organization yet.
          </div>
        )}

        {!isLoading && !orgId && (
          <div className="px-2 py-3 text-xs text-muted-foreground">
            Create an organization first.
          </div>
        )}

        <DropdownMenuSeparator />

        <DropdownMenuItem className="gap-2 p-2" disabled={!orgId} onClick={() => setOpenAdd(true)}>
          <div className="flex size-6 shrink-0 items-center justify-center rounded-md border bg-transparent">
            <IconPlus className="size-4" />
          </div>
          <span className="font-medium text-muted-foreground">New workspace</span>
        </DropdownMenuItem>

        <DropdownMenuItem className="gap-2 p-2" asChild>
          <Link to="/settings" search={{ tab: 'workspaces' }}>
            <div className="flex size-6 shrink-0 items-center justify-center rounded-md border bg-transparent">
              <LayoutGrid className="size-3.5" />
            </div>
            <span className="font-medium text-muted-foreground">Manage workspaces</span>
          </Link>
        </DropdownMenuItem>
        {mobile && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Organizations</DropdownMenuLabel>
            {organizations.map((org) => (
              <DropdownMenuItem
                key={org.id}
                onSelect={() => {
                  if (org.id !== orgId) {
                    resetDrive()
                    selectOrganization(org.id)
                  }
                }}
              >
                <span className="flex-1 truncate">{org.name}</span>
                {org.id === orgId && <Check className="size-4" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem onSelect={() => setAddOrg(true)}>
              <IconPlus />
              Add organization
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
      {mobile && <AddOrganizationForm open={addOrg} onOpenChange={setAddOrg} />}

      {orgId && (
        <AddWorkspaceForm
          orgId={orgId}
          open={openAdd}
          onOpenChange={setOpenAdd}
          onCreated={(ws) => {
            chooseWorkspace(ws.id)
            setOpenAdd(false)
          }}
        />
      )}
    </DropdownMenu>
  )
}
