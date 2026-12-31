import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { formatBytes } from '@cloudrive/shared/lib'
import {
  BusyLabel,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  SheetDescription,
} from '@cloudrive/shared/ui'
import { IconInfoCircle, IconFolder, IconLock, IconChevronDown } from '@tabler/icons-react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Change703, Item703, Scope703 } from '@/lib/api/dtos/access703'
import type { DriveEntry } from '@/lib/api/services/types/s3'

import { accessQueries703 } from '@/lib/api/queries/access703'

import FileIcon from '../dashboard/file-icon'
import { Name703, Role703, role703, roles703 } from './access703-forms'
import { Move703 } from './access703-move'
import { GoogleAccount, Initials } from './shared-controls'

export function GoogleIcon({
  name,
  folder,
  mime,
  large = false,
}: {
  name: string
  folder: boolean
  mime?: string
  large?: boolean
}) {
  const size = large
    ? 'size-12 rounded-xl [&_svg]:size-6'
    : 'size-[30px] rounded-lg [&_svg]:size-[17px]'
  return folder ? (
    <span className={'grid shrink-0 place-items-center bg-primary/10 text-primary ' + size}>
      <IconFolder />
    </span>
  ) : (
    <FileIcon fileName={name} contentType={mime} className={size} />
  )
}

export type Target = Scope703 & { id: string }
type Change = (request: Omit<Change703, 'confirm'>, message: string) => void
export type Details = { accountName?: string; entry?: DriveEntry }

export function Panel({
  target,
  close,
  entry,
  accountName,
}: { target: Target; close: () => void } & Details) {
  const query = useQuery(accessQueries703.item(target, target.id))
  const mutation = useMutation(accessQueries703.change(target))
  const [pending, setPending] = useState<{
    request: Change703
    message: string
  } | null>(null)
  const item = query.data
  if (query.isError || (item && item.id !== target.id))
    return (
      <p role="alert">Could not verify Google access. Refresh and check account permissions.</p>
    )
  if (!item) return <BusyLabel>Checking Google access…</BusyLabel>
  const drive = item.driveId === item.id
  const cap = item.capabilities
  const manage = drive ? cap.canManageMembers : cap.canShare
  const permissions = item.permissions ?? []
  const change: Change = (request, message) => {
    if (mutation.isPending) return
    // Keep the item the user is shown. A refetch may rename it before they confirm.
    setPending({
      request: { ...request, id: item.id, confirm: item.name, parent: item.parents?.[0] },
      message: message + ' “' + item.name + '” (' + item.id + ')',
    })
  }
  const runPending = () => {
    if (!pending || mutation.isPending) return
    const { request } = pending
    setPending(null)
    mutation.mutate(request, {
      onSuccess: () => {
        toast.success('Google Drive updated')
        close()
      },
      onError: () =>
        toast.error(
          'Could not confirm the change. Refresh and check Google permissions and organization policies before retrying.'
        ),
    })
  }
  return (
    <fieldset
      disabled={mutation.isPending}
      className="space-y-6 min-w-0 w-full wrap-anywhere"
      aria-busy={mutation.isPending}
    >
      <div className="flex items-center gap-3">
        <GoogleIcon
          name={item.name}
          folder={drive || item.mimeType === 'application/vnd.google-apps.folder'}
          mime={item.mimeType}
          large
        />
        <div className="min-w-0">
          <h3 className="text-lg font-extrabold" aria-live="polite">
            {item.name}
          </h3>
          <div className="flex flex-wrap gap-2 text-[13px] items-center text-muted-foreground">
            {accountName && <GoogleAccount name={accountName} />}
            {entry && entry.type !== 'folder' && !entry.shortcut && (
              <span>
                {entry.name.includes('.')
                  ? '· ' + entry.name.split('.').at(-1)?.toUpperCase() + ' '
                  : ''}
                · {formatBytes(entry.size)}
              </span>
            )}
          </div>
        </div>
      </div>
      <SheetDescription className="rounded-xl p-4 flex gap-2 text-blue-900 dark:text-blue-200 bg-primary/10">
        <IconInfoCircle className="size-[18px] shrink-0 text-primary" />
        Changes apply directly to Google Drive. Manage Cloudrive share links separately.
      </SheetDescription>
      {mutation.isPending && <BusyLabel>Updating Google Drive…</BusyLabel>}
      {item.unavailable ? (
        <p role="status">
          Google permission details are unavailable. Check sharing rights and organization policies.
        </p>
      ) : (
        <>
          {manage && (
            <Role703
              drive={drive}
              owner={item.ownerRole}
              invite
              label="Invite"
              submit={(role, email) =>
                change(
                  { action: 'invite', role, email },
                  'Email an invitation to ' + email + ' as ' + role703(role, drive) + '?'
                )
              }
            />
          )}
          <section>
            <h4 className="text-base font-extrabold">
              {drive ? 'Shared drive members' : 'People with access'}{' '}
              <span className="ml-1 text-sm text-muted-foreground font-normal">
                {permissions.length}
              </span>
            </h4>
            <ul className="divide-y border-b">
              {permissions.map((p) => {
                const who =
                  p.type === 'anyone'
                    ? 'Anyone with the Google link'
                    : p.emailAddress || p.domain || p.type + ' (' + p.id + ')'
                const request = { permission: p.id, email: p.emailAddress, previous: p.role }
                const canEdit =
                  manage &&
                  !p.self &&
                  !p.deleted &&
                  p.role !== 'owner' &&
                  p.direct &&
                  (p.type === 'user' ||
                    (drive && p.type === 'group') ||
                    (p.type === 'anyone' && !drive && item.ownerRole)) &&
                  (p.role !== 'organizer' || item.ownerRole)
                return (
                  <li key={p.id} className="py-3">
                    <div className="flex flex-wrap items-center gap-3 min-h-11">
                      {p.self ? (
                        <span className="grid size-9 shrink-0 place-items-center rounded-full border">
                          <GoogleAccount />
                        </span>
                      ) : (
                        <Initials name={p.displayName || who} />
                      )}
                      <div className="flex-1 min-w-28">
                        <p className="font-bold">
                          {(p.self && accountName) || p.displayName || who}
                          {p.self && (
                            <span className="ml-1 text-[11px] text-[#006ABF] bg-primary/10 dark:text-primary rounded px-1.5 py-0.5">
                              Connected account
                            </span>
                          )}
                        </p>
                        <p className="text-[13px] text-muted-foreground">
                          {((p.self && accountName) || p.displayName) && who}
                          {p.deleted ? ' · Deleted' : ''}
                          {!p.direct ? ' · Inherited or read only' : ''}
                          {p.pendingOwner ? ' · Pending ownership' : ''}
                          {p.allowFileDiscovery ? ' · Discoverable' : ''}
                        </p>
                      </div>
                      {canEdit && (!p.pendingOwner || item.ownerRole) ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="ml-auto px-1 font-bold max-md:h-11"
                              aria-label={'Access for ' + who + ': ' + role703(p.role, drive)}
                            >
                              {role703(p.role, drive)}
                              <IconChevronDown />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {!p.pendingOwner &&
                              roles703(drive, item.ownerRole).map((role) => (
                                <DropdownMenuItem
                                  key={role}
                                  disabled={role === p.role}
                                  onSelect={() =>
                                    change(
                                      { ...request, action: 'update', role },
                                      'Change access for ' +
                                        who +
                                        ' to ' +
                                        role703(role, drive) +
                                        '?'
                                    )
                                  }
                                >
                                  {role703(role, drive)}
                                </DropdownMenuItem>
                              ))}
                            <DropdownMenuItem
                              className="text-destructive"
                              onSelect={() =>
                                change(
                                  { ...request, action: 'remove' },
                                  'Revoke access for ' + who + '?'
                                )
                              }
                            >
                              Revoke access
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : (
                        <span className="text-[13px] text-muted-foreground">
                          {role703(p.role, drive)}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2 empty:hidden">
                      {item.ownerRole && !item.restricted && !item.driveId && p.type === 'user' && (
                        <>
                          {p.pendingOwner &&
                            p.direct &&
                            p.self &&
                            p.role === 'writer' &&
                            !item.ownedByMe && (
                              <Button
                                onClick={() =>
                                  change(
                                    { ...request, action: 'accept' },
                                    'Accept ownership for ' +
                                      who +
                                      '? The previous owner becomes an editor.'
                                  )
                                }
                              >
                                Accept ownership
                              </Button>
                            )}
                          {item.ownedByMe &&
                            canEdit &&
                            p.emailAddress &&
                            (p.pendingOwner ? (
                              <Button
                                onClick={() =>
                                  change(
                                    { ...request, action: 'cancel' },
                                    'Cancel the ownership invitation for ' +
                                      who +
                                      '? They will remain an editor.'
                                  )
                                }
                              >
                                Cancel transfer
                              </Button>
                            ) : (
                              <>
                                <p className="basis-full text-xs text-muted-foreground">
                                  Personal accounts require acceptance. Within one Google Workspace
                                  organization, transfer is immediate.
                                </p>
                                <Button
                                  variant="outline"
                                  onClick={() =>
                                    change(
                                      { ...request, action: 'offer' },
                                      'Personal accounts only. Give editor access to ' +
                                        who +
                                        ' and offer ownership? You remain the owner until they accept.'
                                    )
                                  }
                                >
                                  Offer ownership
                                </Button>
                                <Button
                                  variant="outline"
                                  onClick={() =>
                                    change(
                                      { ...request, action: 'transfer' },
                                      'Google Workspace only. Immediately transfer ownership to ' +
                                        who +
                                        ' in your organization without waiting for acceptance? You will become an editor. This cannot be undone here.'
                                    )
                                  }
                                >
                                  Transfer ownership
                                </Button>
                              </>
                            ))}
                        </>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
          {!drive && manage && (
            <section className="space-y-3">
              <h4 className="text-base font-extrabold">General access</h4>
              {permissions.some((p) => p.type === 'anyone') ? (
                <p>Anyone with this Google link has access. Change or revoke it above.</p>
              ) : (
                <>
                  <div className="flex gap-3 items-center">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                      <IconLock className="size-4" />
                    </span>
                    <div>
                      <p className="font-bold">Restricted</p>
                      <p className="text-[13px] text-muted-foreground">
                        Only people with access can open this item.
                      </p>
                    </div>
                  </div>
                  {item.ownerRole && (
                    <Role703
                      drive={false}
                      owner
                      label="Enable link"
                      submit={(role) =>
                        change(
                          { action: 'link', role },
                          'Grant anyone with the Google link ' + role703(role, false) + ' access?'
                        )
                      }
                    />
                  )}
                </>
              )}
              {item.webViewLink &&
                /^https:\/\/(drive|docs)\.google\.com\//.test(item.webViewLink) && (
                  <Button
                    variant="outline"
                    onClick={() =>
                      void navigator.clipboard.writeText(item.webViewLink!).then(
                        () => toast.success('Google link copied'),
                        () => toast.error('Could not copy link')
                      )
                    }
                  >
                    Copy Google link
                  </Button>
                )}
            </section>
          )}
        </>
      )}
      {(item.driveId || item.incoming) && <Operations item={item} change={change} scope={target} />}
      <SimpleAlertDialog
        open={!!pending}
        onOpenChange={(next) => !next && setPending(null)}
        onCancel={() => setPending(null)}
        onConfirm={runPending}
        title="Confirm Google Drive change?"
        description={pending?.message ?? ''}
        confirmText="Yes, continue"
        variant={
          pending && ['remove', 'trash', 'deleteDrive'].includes(pending.request.action)
            ? 'destructive'
            : 'primary'
        }
      />
    </fieldset>
  )
}

function Operations({ item, change, scope }: { item: Item703; change: Change; scope: Scope703 }) {
  const c = item.capabilities
  const drive = item.driveId === item.id
  return (
    <div className="space-y-3 border-t pt-3">
      {c.canListChildren && c.canAddChildren && (
        <Name703
          label="New folder"
          submit={(name) =>
            change({ action: 'folder', name }, 'Create “' + name + '” inside this folder?')
          }
        />
      )}
      {(drive ? c.canRenameDrive && item.ownerRole : c.canRename) && (
        <Name703
          key={item.name}
          label="Rename"
          initial={item.name}
          submit={(name) => change({ action: 'rename', name }, 'Rename to “' + name + '”?')}
        />
      )}
      {!drive &&
        !item.restricted &&
        item.driveId &&
        c.canMoveItemWithinDrive &&
        item.parents?.length === 1 && (
          <Move703
            scope={scope}
            drive={item.driveId}
            current={item.id}
            parent={item.parents[0]}
            move={(d) =>
              change(
                { action: 'move', destination: d.id },
                'Move into “' + d.name + '” (' + d.id + ')? Inherited access may change.'
              )
            }
          />
        )}
      {!drive && c.canTrash && item.parents?.length === 1 && (
        <Button
          variant="outline"
          onClick={() =>
            change(
              { action: 'trash' },
              'Move this item and its contents to Google Trash for everyone?'
            )
          }
        >
          Move to Trash
        </Button>
      )}
      {drive && item.ownerRole && c.canDeleteDrive && (
        <Button
          variant="outline"
          onClick={() =>
            change(
              { action: 'deleteDrive' },
              'Permanently delete this empty shared drive? This cannot be undone.'
            )
          }
        >
          Delete empty drive
        </Button>
      )}
    </div>
  )
}
