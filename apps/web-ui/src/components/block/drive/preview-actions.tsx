import { axiosErrorMessage } from '@cloudrive/shared/lib'
import {
  IconSquare,
  IconSquareCheck,
  IconFolderShare,
  IconTags,
  IconTrash,
} from '@tabler/icons-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type RefObject } from 'react'
import { toast } from 'sonner'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import { driveItem } from '@/lib/api/models/collection'
import { queries } from '@/lib/api/queries'
import { changeQuery701, fileChange, refreshFiles } from '@/lib/api/queries/files701'
import { entryKey } from '@/lib/api/services/types/s3'

import type { Target } from './drive-destination-picker'
import type { Marks } from './preview-host'

import { AddToCollection } from '../collections/add-to-collection'
import { DriveMoveDialog } from './drive-entry-dialogs'
import { useFiles701 } from './files701'
import Confirmation from './files701-confirm'
import { Tool } from './preview-controls'
import { syncStars } from './starred-store'
import { triagePermissions } from './triage'

export function usePreviewActions(
  ws: string,
  file: DriveEntry | undefined,
  prefix: string,
  remove: () => void,
  viewer: RefObject<HTMLDivElement | null>,
  targets?: Target[],
  selection?: Marks
) {
  const [dialog, setDialog] = useState<'move' | 'collect'>()
  const files = useFiles701(ws, prefix)
  const client = useQueryClient()
  const change = useMutation(changeQuery701(ws))
  const restore = useMutation(changeQuery701(ws))
  const local = useMutation(queries.drive.execute(ws, syncStars))
  if (!file) return {}
  const target = targets?.find((t) => t.id === file.account_id)
  const { trash, move, collect } = triagePermissions(file, target?.kind)
  const id = entryKey(file, prefix)
  const checked = selection?.has(id)
  const close = () => setDialog(undefined)
  const path = file.prefix ?? prefix
  const entry = { ...file, prefix: path }
  async function moveToTrash() {
    viewer.current?.focus()
    try {
      await change.mutateAsync(fileChange(entry, 'trash'))
    } catch (error) {
      toast.error('Could not move to Trash', { description: axiosErrorMessage(error) })
      return
    }
    if (viewer.current) {
      if (checked) selection?.toggle(id, false)
      remove()
    }
    refreshFiles(client, ws, [entry])
    toast.success(`Moved “${entry.name}” to Trash`, {
      position: 'top-center',
      duration: 8000,
      actionButtonStyle: { pointerEvents: 'auto' },
      action: {
        label: 'Undo',
        onClick: async () => {
          viewer.current?.focus()
          try {
            await restore.mutateAsync(fileChange(entry, 'restore'))
            refreshFiles(client, ws, [entry])
            toast.success('Restored ' + entry.name, { position: 'top-center' })
          } catch (error) {
            toast.error('Could not restore ' + entry.name, {
              description: axiosErrorMessage(error),
            })
          }
        },
      },
    })
  }
  const busy = change.isPending
  const mark = () => selection?.toggle(id, false)
  const openMove = () => setDialog('move')
  const openCollection = () => setDialog('collect')
  return {
    busy,
    dialog,
    shortcut(key: string) {
      if (dialog || busy) return false
      if (key === 'Delete' && trash) void moveToTrash()
      else if (key.toLowerCase() === 'm' && move) openMove()
      else if (key.toLowerCase() === 's' && collect) openCollection()
      else if (key === ' ' && selection) mark()
      else return false
      return true
    },
    buttons: (
      <>
        {selection && (
          <Tool
            icon={checked ? IconSquareCheck : IconSquare}
            label="Select"
            aria-pressed={checked}
            aria-keyshortcuts="Space"
            onClick={mark}
            disabled={busy}
          />
        )}
        {move && (
          <Tool
            icon={IconFolderShare}
            label="Move"
            aria-keyshortcuts="M"
            onClick={openMove}
            disabled={busy}
          />
        )}
        {collect && (
          <Tool
            icon={IconTags}
            label="Add to collection"
            aria-keyshortcuts="S"
            onClick={openCollection}
            disabled={busy}
          />
        )}
        {trash && (
          <Tool
            icon={IconTrash}
            label="Move to Trash"
            aria-keyshortcuts="Delete"
            onClick={moveToTrash}
            disabled={busy}
          />
        )}
      </>
    ),
    overlay:
      dialog === 'collect' && collect ? (
        <AddToCollection wsId={ws} item={driveItem(entry, path)} close={close} />
      ) : (
        dialog === 'move' &&
        move &&
        target &&
        (target.kind === 'google' ? (
          <Confirmation
            files={{ ...files, close }}
            onSuccess={remove}
            request={{ action: 'move', entries: [entry] }}
          />
        ) : (
          <DriveMoveDialog
            wsId={ws}
            entry={entry}
            target={target}
            prefix={path}
            close={close}
            save={async (destination) => {
              try {
                await local.mutateAsync({
                  account: entry.account_id,
                  key: path + entry.name,
                  action: 'move',
                  destination,
                })
                toast.success('Moved')
                remove()
                return true
              } catch (error) {
                toast.error(axiosErrorMessage(error))
                return false
              }
            }}
          />
        ))
      ),
  }
}
