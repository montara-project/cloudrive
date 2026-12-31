import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { Button, Field, FieldError, FieldLabel } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Building2, Hash, Link, Loader2, LockKeyhole } from 'lucide-react'
import slugify from 'slugify'
import { toast } from 'sonner'

import { OnboardingSurveySchema } from '@/lib/api/dtos/onboarding/schema'
import { CreateOrganizationSchema } from '@/lib/api/dtos/organization/schema'
import { queries } from '@/lib/api/queries'

type SurveyFormValues = {
  referral_source: string
  referral_source_detail: string
  use_cases: string[]
  use_case_detail: string
}

type OrgFormValues = {
  name: string
  slug: string
  logo: string
}

type StepOrganizationProps = {
  survey: SurveyFormValues
  defaultValues: OrgFormValues
  /** Receives the step's current values so going back never loses answers. */
  onBack: (values: OrgFormValues) => void
  /** Called with the created organization's id and submitted values once this step succeeds. */
  onCreated: (organizationId: string, values: OrgFormValues) => void
}

// The create endpoint returns the bare organization JSON, while older client
// typings wrap it in { data } — accept both shapes when pulling the id out.
function extractOrganizationId(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null
  const direct = body as { id?: unknown; data?: { id?: unknown } }
  if (typeof direct.id === 'string') return direct.id
  if (direct.data && typeof direct.data.id === 'string') return direct.data.id
  return null
}

const activeInputWrapClass =
  'flex h-[54px] items-center gap-3 rounded-[12px] border-[1.2px] border-[#C7D3E3] bg-white px-4 transition-colors focus-within:border-[#0078d4] focus-within:ring-2 focus-within:ring-[#0078d4]/20 data-[invalid=true]:border-[#C02626] dark:border-border dark:bg-[#131B2B] dark:focus-within:border-[#4C9EFF] dark:focus-within:ring-[#4C9EFF]/25 dark:data-[invalid=true]:border-destructive'

const activeInputClass =
  'h-full min-w-0 flex-1 bg-transparent font-nunito text-[16px] leading-[1.4] font-semibold text-[#0F172B] placeholder:text-[#62748E] focus:outline-none dark:text-[#EEF2F7] dark:placeholder:text-[#9FB0C9]'

export default function StepOrganization({
  survey,
  defaultValues,
  onBack,
  onCreated,
}: StepOrganizationProps) {
  const submitSurvey = useMutation(queries.onboarding.submitSurvey())
  const createOrganization = useMutation(queries.organizations.create())

  const form = useAppForm({
    defaultValues,
    validators: {
      onSubmit: CreateOrganizationSchema,
      onChange: CreateOrganizationSchema,
    },
    onSubmit: async ({ value }) => {
      // The survey is required, so it must land before the organization is
      // created; the endpoint is an upsert, so retrying after a failed org
      // creation is safe. Answers were validated per step — re-parse as a
      // guard.
      const parsed = OnboardingSurveySchema.safeParse(survey)
      if (!parsed.success) {
        toast.error('Something is missing in your answers. Please go back and check them.')
        return
      }

      try {
        await submitSurvey.mutateAsync(parsed.data)
        const created = await createOrganization.mutateAsync(value)
        const organizationId = extractOrganizationId(created)
        if (!organizationId) {
          toast.error('Organization created, but its id was missing from the response.')
          return
        }
        toast.success('Organization created')
        onCreated(organizationId, value)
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
                    htmlFor="org-name"
                    className="font-nunito text-[16px] leading-[1.4] font-extrabold text-[#0F172B] dark:text-[#EEF2F7]"
                  >
                    Organization name{' '}
                    <span className="text-[#C02626] dark:text-destructive" aria-hidden="true">
                      *
                    </span>
                  </FieldLabel>
                </div>
                <div data-invalid={isInvalid} className={activeInputWrapClass}>
                  <Building2
                    className="size-[19px] shrink-0 text-[#536D8B] dark:text-[#9FB0C9]"
                    aria-hidden="true"
                  />
                  <input
                    id="org-name"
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
                    placeholder="Acme Inc."
                    className={activeInputClass}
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
                    htmlFor="org-slug"
                    className="font-nunito text-[16px] leading-[1.4] font-extrabold text-[#0F172B] dark:text-[#EEF2F7]"
                  >
                    Slug{' '}
                    <span className="text-[#C02626] dark:text-destructive" aria-hidden="true">
                      *
                    </span>
                  </FieldLabel>
                  <span
                    id="org-slug-hint"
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
                    id="org-slug"
                    name={field.name}
                    type="text"
                    value={field.state.value}
                    disabled
                    aria-describedby="org-slug-hint"
                    aria-invalid={isInvalid}
                    placeholder="acme-inc"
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
          name="logo"
          children={(field) => {
            const isInvalid = field.state.meta.errors.length > 0

            return (
              <Field data-invalid={isInvalid} className="gap-2">
                <div className="flex items-baseline gap-[5px]">
                  <FieldLabel
                    htmlFor="org-logo"
                    className="font-nunito text-[16px] leading-[1.4] font-extrabold text-[#0F172B] dark:text-[#EEF2F7]"
                  >
                    Logo URL{' '}
                    <span className="text-[14px] font-semibold text-[#51647E] dark:text-[#9FB0C9]">
                      (optional)
                    </span>
                  </FieldLabel>
                </div>
                <div data-invalid={isInvalid} className={activeInputWrapClass}>
                  <Link
                    className="size-[19px] shrink-0 text-[#536D8B] dark:text-[#9FB0C9]"
                    aria-hidden="true"
                  />
                  <input
                    id="org-logo"
                    name={field.name}
                    type="text"
                    inputMode="url"
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    aria-invalid={isInvalid}
                    placeholder="https://example.com/logo.png"
                    className={activeInputClass}
                  />
                </div>
                {isInvalid && <FieldError errors={field.state.meta.errors} />}
              </Field>
            )
          }}
        />
      </div>

      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-[22px] dark:border-border">
        <form.Subscribe selector={(state) => state.values}>
          {(values) => (
            <Button
              type="button"
              variant="ghost"
              className="-ms-3 h-[48px] min-h-[44px] gap-2 rounded-full px-3 font-nunito text-[16px] leading-[1.4] font-extrabold text-[#51647E] hover:bg-[#F0F7FF] hover:text-[#0F172B] dark:text-[#9FB0C9] dark:hover:bg-[#14294A] dark:hover:text-[#EEF2F7]"
              onClick={() => onBack(values)}
            >
              <ArrowLeft className="size-[18px] opacity-100" aria-hidden="true" />
              Back
            </Button>
          )}
        </form.Subscribe>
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
              Create organization
              <ArrowRight className="size-[18px]" aria-hidden="true" />
            </Button>
          )}
        </form.Subscribe>
      </div>
    </form>
  )
}

export type { OrgFormValues }
