import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { Button, Field, FieldError, FieldLabel } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { ArrowRight, CircleCheck, Folder, Hash, Loader2, LockKeyhole } from 'lucide-react'
import slugify from 'slugify'
import { toast } from 'sonner'

import { CreateWorkspaceSchema } from '@/lib/api/dtos/workspace/schema'
import { queries } from '@/lib/api/queries'

type WorkspaceFormValues = {
  name: string
  slug: string
  description: string
}

type StepWorkspaceProps = {
  /** The organization created in the previous step. */
  orgId: string
}

/**
 * Final wizard step: the first workspace inside the freshly created
 * organization. There is no Back here on purpose because the organization
 * already exists, so going back would only offer to re-create it.
 */
export default function StepWorkspace({ orgId }: StepWorkspaceProps) {
  const navigate = useNavigate()
  const createWorkspace = useMutation(queries.workspaces.create(orgId))

  const form = useAppForm({
    defaultValues: {
      name: '',
      slug: '',
      description: '',
    } satisfies WorkspaceFormValues,
    validators: {
      onSubmit: CreateWorkspaceSchema,
      onChange: CreateWorkspaceSchema,
    },
    onSubmit: async ({ value }) => {
      try {
        await createWorkspace.mutateAsync(value)
        toast.success('Your workspace is ready. Welcome to Cloudrive!')
        // The workspace query for this org is invalidated by the mutation,
        // and the dashboard context picks the first org + workspace.
        navigate({ to: '/dashboard', replace: true })
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        form.handleSubmit()
      }}
      className="flex flex-1 flex-col gap-6"
    >
      <div className="flex flex-col gap-5 sm:gap-[26px]">
        <form.Field
          name="name"
          children={(field) => {
            const isInvalid = field.state.meta.errors.length > 0

            return (
              <Field data-invalid={isInvalid} className="gap-2">
                <div className="flex items-center gap-[5px]">
                  <FieldLabel
                    htmlFor="ws-name"
                    className="font-nunito text-[16px] leading-[1.4] font-extrabold text-[#0F172B] dark:text-[#EEF2F7]"
                  >
                    Workspace name{' '}
                    <span className="text-[#C02626] dark:text-destructive" aria-hidden="true">
                      *
                    </span>
                  </FieldLabel>
                </div>
                <div
                  data-invalid={isInvalid}
                  className="flex h-[54px] items-center gap-3 rounded-[12px] border-[1.2px] border-[#C7D3E3] bg-white px-4 transition-colors focus-within:border-[#0078d4] focus-within:ring-2 focus-within:ring-[#0078d4]/20 data-[invalid=true]:border-[#C02626] dark:border-border dark:bg-[#131B2B] dark:focus-within:border-[#4C9EFF] dark:focus-within:ring-[#4C9EFF]/25 dark:data-[invalid=true]:border-destructive"
                >
                  <Folder
                    className="size-[19px] shrink-0 text-[#536D8B] dark:text-[#9FB0C9]"
                    aria-hidden="true"
                  />
                  <input
                    id="ws-name"
                    name={field.name}
                    type="text"
                    aria-required="true"
                    aria-invalid={isInvalid}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => {
                      const next = e.target.value
                      field.handleChange(next)
                      form.setFieldValue('slug', slugify(next, { lower: true, strict: true }))
                    }}
                    placeholder="Production"
                    className="h-full min-w-0 flex-1 bg-transparent font-nunito text-[16px] leading-[1.4] font-semibold text-[#0F172B] placeholder:text-[#62748E] focus:outline-none dark:text-[#EEF2F7] dark:placeholder:text-[#9FB0C9]"
                  />
                </div>
                {isInvalid && <FieldError errors={field.state.meta.errors} />}
              </Field>
            )
          }}
        />

        <form.Field
          name="slug"
          children={(field) => {
            const isInvalid = field.state.meta.errors.length > 0

            return (
              <Field data-invalid={isInvalid} className="gap-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <FieldLabel
                    htmlFor="ws-slug"
                    className="font-nunito text-[16px] leading-[1.4] font-extrabold text-[#0F172B] dark:text-[#EEF2F7]"
                  >
                    Slug{' '}
                    <span className="text-[#C02626] dark:text-destructive" aria-hidden="true">
                      *
                    </span>
                  </FieldLabel>
                  <span
                    id="ws-slug-hint"
                    className="font-nunito text-[13px] leading-[1.4] font-semibold text-[#51647E] dark:text-[#9FB0C9]"
                  >
                    Generated from the name
                  </span>
                </div>
                <div className="flex h-[54px] items-center gap-3 rounded-[12px] border-[1.2px] border-[#DFE6EF] bg-[#F4F7FB] px-4 dark:border-border/70 dark:bg-[#0F1726]">
                  <Hash
                    className="size-[19px] shrink-0 text-[#73859A] dark:text-[#6B7A93]"
                    aria-hidden="true"
                  />
                  <input
                    id="ws-slug"
                    name={field.name}
                    type="text"
                    value={field.state.value}
                    disabled
                    aria-describedby="ws-slug-hint"
                    aria-invalid={isInvalid}
                    placeholder="production"
                    className="h-full min-w-0 flex-1 bg-transparent font-geist-mono text-[15px] leading-[1.4] font-medium text-[#51647E] placeholder:text-[#62748E] focus:outline-none disabled:cursor-not-allowed dark:text-[#9FB0C9] dark:placeholder:text-[#6B7A93]"
                  />
                  <LockKeyhole
                    className="size-4 shrink-0 text-[#51647E] dark:text-[#9FB0C9]"
                    aria-hidden="true"
                  />
                </div>
                {isInvalid && <FieldError errors={field.state.meta.errors} />}
              </Field>
            )
          }}
        />

        <form.Field
          name="description"
          children={(field) => {
            const isInvalid = field.state.meta.errors.length > 0

            return (
              <Field data-invalid={isInvalid} className="gap-2">
                <div className="flex items-baseline gap-[5px]">
                  <FieldLabel
                    htmlFor="ws-description"
                    className="font-nunito text-[16px] leading-[1.4] font-extrabold text-[#0F172B] dark:text-[#EEF2F7]"
                  >
                    Description{' '}
                    <span className="text-[14px] font-semibold text-[#51647E] dark:text-[#9FB0C9]">
                      (optional)
                    </span>
                  </FieldLabel>
                </div>
                <textarea
                  id="ws-description"
                  name={field.name}
                  rows={3}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  aria-invalid={isInvalid}
                  data-invalid={isInvalid}
                  placeholder="Release builds and shared files for the engineering team."
                  className="min-h-[96px] w-full resize-none rounded-[12px] border-[1.2px] border-[#C7D3E3] bg-white px-4 py-3.5 font-nunito text-[16px] leading-[1.4] font-semibold text-[#0F172B] transition-colors placeholder:text-[#62748E] focus:border-[#0078d4] focus:ring-2 focus:ring-[#0078d4]/20 focus:outline-none data-[invalid=true]:border-[#C02626] dark:border-border dark:bg-[#131B2B] dark:text-[#EEF2F7] dark:placeholder:text-[#9FB0C9] dark:focus:border-[#4C9EFF] dark:focus:ring-[#4C9EFF]/25 dark:data-[invalid=true]:border-destructive"
                />
                {isInvalid && <FieldError errors={field.state.meta.errors} />}
              </Field>
            )
          }}
        />
      </div>

      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-[22px] dark:border-border">
        <p
          role="status"
          className="flex items-center gap-2 font-nunito text-[14px] leading-[1.4] font-bold text-[#087449] dark:text-[#8DEFC1]"
        >
          <CircleCheck
            className="size-[18px] shrink-0 text-[#0F8A55] dark:text-[#56D69D]"
            aria-hidden="true"
          />
          Organization created
        </p>

        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button
              type="submit"
              radius="full"
              disabled={isSubmitting}
              className="h-[50px] min-h-[44px] gap-3 bg-[#0078d4] px-[25px] font-nunito text-[16px] leading-[1.4] font-extrabold text-white shadow-none hover:bg-[#0069BF] active:bg-[#005EA9] dark:bg-[#4C9EFF] dark:text-[#081929] dark:hover:bg-[#7EC0FF]"
            >
              {isSubmitting && (
                <Loader2
                  aria-hidden="true"
                  className="size-[18px] animate-spin motion-reduce:animate-none"
                />
              )}
              Create workspace
              <ArrowRight className="size-[18px]" aria-hidden="true" />
            </Button>
          )}
        </form.Subscribe>
      </div>
    </form>
  )
}
