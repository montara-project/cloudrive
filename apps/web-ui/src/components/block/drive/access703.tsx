import { SimpleDialog } from '@cloudrive/shared/block'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { useQuery, useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Change703, Item703, Scope703 } from '@/lib/api/dtos/access703'

import { accessQueries703 } from '@/lib/api/queries/access703'

import { Name703, Role703, role703 } from './access703-forms'
import { Move703 } from './access703-move'

type Target = Scope703 & { id: string }
type Change = (request: Omit<Change703, 'confirm'>, message: string) => void
export function AccessButton703({
  label = 'Google access',
  ...props
}: Target & { label?: string }) {
  const [open, set] = useState(false)
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => set(true)}>
        {label}
      </Button>
      <Access703 {...props} open={open} onOpenChange={set} />
    </>
  )
}

export function Access703({
  open,
  onOpenChange,
  ...target
}: Target & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <SimpleDialog
      size="lg"
      title="Google access"
      description="Changes apply directly to Google Drive. Cloudrive share links are managed separately."
      open={open}
      onOpenChange={onOpenChange}
    >
      {open && (
        <Panel key={JSON.stringify(target)} target={target} close={() => onOpenChange(false)} />
      )}
    </SimpleDialog>
  )
}
function Panel({ target, close }: { target: Target; close: () => void }) {
  const query = useQuery(accessQueries703.item(target, target.id))
  const mutation = useMutation(accessQueries703.change(target))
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
    if (mutation.isPending || !window.confirm(message + '\n“' + item.name + '” (' + item.id + ')'))
      return
    mutation.mutate(
      { ...request, id: item.id, confirm: item.name, parent: item.parents?.[0] },
      {
        onSuccess: () => {
          toast.success('Google Drive updated')
          close()
        },
        onError: () =>
          toast.error(
            'Could not confirm the change. Refresh and check Google permissions and organization policies before retrying.'
          ),
      }
    )
  }
  return (
    <fieldset
      disabled={mutation.isPending}
      className="space-y-4 min-w-0 wrap-anywhere"
      aria-busy={mutation.isPending}
    >
      <h3 className="font-semibold">{item.name}</h3>
      {mutation.isPending && <BusyLabel>Updating Google Drive…</BusyLabel>}
      {item.unavailable ? (
        <p role="status">
          Google permission details are unavailable. Check sharing rights and organization policies.
        </p>
      ) : (
        <>
          <h4 className="font-medium">{drive ? 'Shared drive members' : 'People with access'}</h4>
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
          <ul className="divide-y">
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
                <li key={p.id} className="space-y-2 py-3">
                  <p>
                    {who} · {role703(p.role, drive)}
                    {p.self ? ' (connected account)' : ''}
                    {p.deleted ? ' · Deleted' : ''}
                    {!p.direct ? ' · Inherited or read only' : ''}
                    {p.pendingOwner ? ' · Pending ownership' : ''}
                    {p.allowFileDiscovery ? ' · Discoverable' : ''}
                  </p>
                  {canEdit && !p.pendingOwner && (
                    <Role703
                      key={p.role}
                      drive={drive}
                      owner={item.ownerRole}
                      initial={p.role}
                      label="Update"
                      submit={(role) =>
                        change(
                          { ...request, action: 'update', role },
                          'Change access for ' + who + ' to ' + role703(role, drive) + '?'
                        )
                      }
                    />
                  )}
                  <div className="flex flex-wrap gap-2">
                    {canEdit && (!p.pendingOwner || item.ownerRole) && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          change({ ...request, action: 'remove' }, 'Revoke access for ' + who + '?')
                        }
                      >
                        Revoke
                      </Button>
                    )}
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
          {!drive && manage && (
            <section className="space-y-2 border-t pt-3">
              <h4 className="font-medium">Google link</h4>
              {permissions.some((p) => p.type === 'anyone') ? (
                <p>Anyone with this Google link has access. Change or revoke it above.</p>
              ) : (
                <>
                  <p>Restricted to people with access.</p>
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
