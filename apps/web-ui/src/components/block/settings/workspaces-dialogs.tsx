import { SimpleDialog } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import {
  Button,
  BusyLabel,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  Textarea,
} from '@cloudrive/shared/ui'
import { IconPlus } from '@tabler/icons-react'
import { useMutation } from '@tanstack/react-query'
import slugify from 'slugify'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { CreateWorkspaceSchema } from '@/lib/api/dtos/workspace/schema'
import { queries } from '@/lib/api/queries'

export const primary =
  'h-[42px] rounded-full bg-[#0078d4] px-5 font-extrabold text-white shadow-none hover:bg-[#0068ba] max-md:h-11'
const slugFor = (value: string) => slugify(value, { lower: true, strict: true })
const control =
  'rounded-[10px] border-[#cddbed] px-3 text-[15px] shadow-none focus-visible:border-[#0078d4] focus-visible:ring-1 focus-visible:ring-[#0078d4] dark:border-border'

export function NewWorkspace({
  orgId,
  organization,
  close,
  created,
}: {
  orgId: string
  organization: string
  close: () => void
  created: (id: string) => void
}) {
  const mutation = useMutation(queries.workspaces.createWithAdmin(orgId))
  const form = useAppForm({
    defaultValues: { name: '', slug: '', description: '' },
    validators: { onSubmit: CreateWorkspaceSchema },
    onSubmit: async ({ value }) => {
      try {
        const result = await mutation.mutateAsync({
          ...value,
          name: value.name.trim(),
          description: value.description.trim(),
        })
        created(result.workspace.id)
        close()
        if (!result.added)
          toast.warning(
            'Workspace created, but your admin membership could not be added. Use Add member to try again.'
          )
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) close()
      }}
    >
      <DialogContent
        showCloseButton={!mutation.isPending}
        className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[588px] rounded-[20px] border-[#dfe8f2] p-0 font-nunito text-[15px] font-semibold text-[#14243d] shadow-xl sm:rounded-[20px] dark:border-border dark:text-foreground"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void form.handleSubmit()
          }}
        >
          <div className="space-y-[18px] p-5 sm:p-7">
            <div>
              <DialogTitle className="mb-3 pr-7 text-2xl font-black tracking-tight">
                New workspace
              </DialogTitle>
              <DialogDescription className="text-[15px] leading-[23px] text-[#465f7c] dark:text-muted-foreground">
                Create a workspace in {organization} for a separate set of people, storage accounts
                and S3 access keys.
              </DialogDescription>
            </div>
            {(['name', 'slug', 'description'] as const).map((key) => (
              <form.Field key={key} name={key}>
                {(field) => {
                  const error = field.state.meta.errors[0]?.message
                  const id = 'workspace-' + key
                  return (
                    <div>
                      <label htmlFor={id} className="mb-2 block text-sm font-extrabold">
                        {key === 'name'
                          ? 'Workspace name'
                          : key === 'slug'
                            ? 'Slug'
                            : 'Description'}{' '}
                        {key === 'description' ? (
                          <span className="font-semibold text-muted-foreground">(optional)</span>
                        ) : (
                          <span className="text-red-600">*</span>
                        )}
                      </label>
                      {key === 'description' ? (
                        <Textarea
                          id={id}
                          className={control + ' min-h-[84px] py-3'}
                          value={field.state.value}
                          onChange={(e) => field.handleChange(e.target.value)}
                        />
                      ) : (
                        <Input
                          id={id}
                          required
                          pattern={key === 'name' ? '.*\\S.*' : undefined}
                          className={control + ' h-[46px]'}
                          value={field.state.value}
                          aria-invalid={!!error}
                          aria-describedby={error ? id + '-error' : undefined}
                          onChange={(e) => {
                            const next = e.target.value
                            if (
                              key === 'name' &&
                              form.getFieldValue('slug') === slugFor(field.state.value)
                            )
                              form.setFieldValue('slug', slugFor(next))
                            field.handleChange(next)
                          }}
                        />
                      )}
                      {error && (
                        <p
                          role="alert"
                          id={id + '-error'}
                          className="mt-1 text-sm text-destructive"
                        >
                          {error}
                        </p>
                      )}
                    </div>
                  )
                }}
              </form.Field>
            ))}
          </div>
          <footer className="flex flex-wrap justify-end gap-2.5 border-t bg-[#f7f9fc] p-5 sm:px-7 dark:bg-muted">
            <Button
              type="button"
              variant="outline"
              disabled={mutation.isPending}
              onClick={close}
              className="h-[42px] rounded-full px-4 font-bold shadow-none"
            >
              Cancel
            </Button>
            <Button className={primary} type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? (
                <BusyLabel>Creating…</BusyLabel>
              ) : (
                <>
                  <IconPlus />
                  Create workspace
                </>
              )}
            </Button>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function RenameWorkspace({
  workspace,
  close,
}: {
  workspace: Models.Workspace
  close: () => void
}) {
  const update = useMutation(queries.workspaces.update(workspace.id))
  const form = useAppForm({
    defaultValues: { name: workspace.name },
    onSubmit: async ({ value }) => {
      if (!value.name.trim()) return
      try {
        await update.mutateAsync({
          name: value.name.trim(),
          slug: workspace.slug,
          description: workspace.description ?? '',
        })
        toast.success('Workspace renamed')
        close()
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  return (
    <SimpleDialog
      open
      title="Rename workspace"
      description="The new name shows everywhere this workspace appears."
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void form.handleSubmit()
        }}
      >
        <form.AppField name="name">
          {(field) => <field.TextField label="Name" asterisk />}
        </form.AppField>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button disabled={update.isPending} type="submit">
            Rename
          </Button>
        </div>
      </form>
    </SimpleDialog>
  )
}
