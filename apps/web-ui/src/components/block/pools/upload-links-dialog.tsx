import { SimpleDialog } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { IconLinkOff, IconPlus } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type { UploadLink } from '@/lib/api/models/upload-link'

import { CopyLink, LinkLifetime, pillPrimary } from '@/components/block/common/link-parts'
import { splitTypes, UploadLinkSchema } from '@/lib/api/dtos/link-guards'
import { uploadLinksQuery, useUploadLinkMutations } from '@/lib/api/queries/upload-links'

import { Notice } from './pool-parts'

type Props = {
  wsId: string
  poolId: string
  folderId: string
  folderName: string
  canCreate: boolean
  close: () => void
}

export function UploadLinksDialog(props: Props) {
  const { wsId, poolId, folderId, folderName, canCreate, close } = props
  const [creating, setCreating] = useState(false)
  const [url, setUrl] = useState('')
  const [selected, setSelected] = useState<UploadLink>()
  const query = useQuery(uploadLinksQuery(wsId, poolId))
  const { revoke } = useUploadLinkMutations(wsId, poolId)
  const links = query.data ?? []
  return (
    <SimpleDialog
      open
      onOpenChange={(open) => !open && close()}
      title={creating ? 'New upload link' : 'Upload links'}
      description={
        creating
          ? `Anyone with this link can add files to “${folderName}”. They cannot see what is inside.`
          : 'People with an upload link can add files to a folder without signing in or seeing its contents.'
      }
    >
      {url ? (
        <div className="flex flex-col gap-4">
          <p>Copy this link now. It is not shown again.</p>
          <CopyLink label="Upload link" url={url} />
        </div>
      ) : creating ? (
        <UploadLinkForm {...props} created={setUrl} back={() => setCreating(false)} />
      ) : (
        <div className="flex flex-col gap-4">
          {query.isPending ? (
            <BusyLabel>Loading upload links…</BusyLabel>
          ) : query.isError ? (
            <Notice error={query.error} retry={() => void query.refetch()} />
          ) : !links.length ? (
            <p className="text-muted-foreground">No active upload links in this pool.</p>
          ) : (
            <ul className="scrollbar-seamless max-h-80 divide-y overflow-y-auto rounded-xl border text-sm">
              {links.map((link) => (
                <li key={link.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1 basis-52 wrap-anywhere">
                    <p className="font-bold">{link.name}</p>
                    <p className="text-muted-foreground">
                      {link.folder_id === folderId ? 'This folder' : 'Another folder'} ·{' '}
                      {link.file_count} of {link.max_files} files ·{' '}
                      {formatBytes(link.max_file_size)} each
                      {link.allowed_types.length > 0 && ` · ${link.allowed_types.join(', ')}`}
                    </p>
                    <p className="text-muted-foreground">
                      Expires {new Date(link.expires_at).toLocaleString()}
                    </p>
                  </div>
                  {selected?.id === link.id ? (
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setSelected(undefined)}>
                        Keep
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        autoFocus
                        disabled={revoke.isPending}
                        onClick={() =>
                          revoke.mutate(link.id, {
                            onSuccess: () => toast.success('Upload link revoked'),
                            onError: toastAxiosError,
                          })
                        }
                      >
                        Revoke now
                      </Button>
                    </div>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive max-md:h-11"
                      aria-label={`Revoke ${link.name}`}
                      onClick={() => setSelected(link)}
                    >
                      <IconLinkOff /> Revoke
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="flex justify-end">
            <Button
              className={pillPrimary}
              disabled={!canCreate}
              title={canCreate ? undefined : 'No account can receive uploads right now'}
              onClick={() => setCreating(true)}
            >
              <IconPlus /> New link to this folder
            </Button>
          </div>
        </div>
      )}
    </SimpleDialog>
  )
}

function UploadLinkForm({
  wsId,
  poolId,
  folderId,
  folderName,
  created,
  back,
}: Props & { created: (url: string) => void; back: () => void }) {
  const { create } = useUploadLinkMutations(wsId, poolId)
  const form = useAppForm({
    defaultValues: {
      name: folderName,
      days: 7,
      max_files: '20',
      max_size_mb: '1024',
      allowed_types: '',
    },
    validators: { onSubmit: UploadLinkSchema },
    onSubmit: async ({ value }) => {
      try {
        const token = await create.mutateAsync({
          folder_id: folderId,
          name: value.name.trim(),
          days: value.days,
          max_files: Number(value.max_files),
          max_file_size: Number(value.max_size_mb) * 1024 * 1024,
          allowed_types: splitTypes(value.allowed_types),
        })
        created(`${window.location.origin}/drop#${token}`)
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <form.AppField
        name="name"
        children={(field) => (
          <field.TextField label="Title shown to visitors" asterisk maxLength={255} />
        )}
      />
      <form.Field
        name="days"
        children={(field) => <LinkLifetime value={field.state.value} change={field.handleChange} />}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <form.AppField
          name="max_files"
          children={(field) => (
            <field.TextField label="Maximum files" asterisk inputMode="numeric" />
          )}
        />
        <form.AppField
          name="max_size_mb"
          children={(field) => (
            <field.TextField label="Maximum size per file (MB)" asterisk inputMode="numeric" />
          )}
        />
      </div>
      <form.AppField
        name="allowed_types"
        children={(field) => (
          <field.TextField label="Accepted file types (optional)" placeholder=".pdf, image/*" />
        )}
      />
      <div className="flex flex-wrap justify-end gap-2.5">
        <Button
          type="button"
          variant="outline"
          className="h-11 rounded-full border-border px-5 font-bold shadow-none sm:h-[42px]"
          onClick={back}
        >
          Back
        </Button>
        <Button type="submit" className={pillPrimary} disabled={create.isPending}>
          {create.isPending ? <BusyLabel>Creating…</BusyLabel> : 'Create upload link'}
        </Button>
      </div>
    </form>
  )
}
