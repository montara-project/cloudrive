import type { ComponentType } from 'react'

import { useAppForm } from '@cloudrive/shared/hooks'
import { cn } from '@cloudrive/shared/lib'
import { Button, Checkbox, Field, FieldError, Label } from '@cloudrive/shared/ui'
import {
  ArrowLeft,
  ArrowRight,
  Braces,
  Check,
  CloudUpload,
  Ellipsis,
  Images,
  Terminal,
  Users,
} from 'lucide-react'

import { UseCasesStepSchema } from '@/lib/api/dtos/onboarding/schema'

type UseCaseOption = {
  value: string
  label: string
  description: string
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>
}

const USE_CASE_OPTIONS: UseCaseOption[] = [
  {
    value: 'personal_backup',
    label: 'Personal backup',
    description: 'Keep my files safe in the cloud',
    icon: CloudUpload,
  },
  {
    value: 'team_collaboration',
    label: 'Team collaboration',
    description: 'Share files and work together',
    icon: Users,
  },
  {
    value: 's3_api_integration',
    label: 'S3-compatible integration',
    description: 'Connect apps through the S3 API',
    icon: Braces,
  },
  {
    value: 'media_archive',
    label: 'Media & archive',
    description: 'Store photos and videos long term',
    icon: Images,
  },
  {
    value: 'development',
    label: 'Development & testing',
    description: 'Set up storage for my projects',
    icon: Terminal,
  },
  {
    value: 'other',
    label: 'Other',
    description: 'Something else',
    icon: Ellipsis,
  },
]

export const USE_CASE_LABEL_BY_VALUE: Record<string, string> = Object.fromEntries(
  USE_CASE_OPTIONS.map((option) => [option.value, option.label])
)

export function formatUseCasesSummary(values: string[]): string {
  const labels = values.map((value) => USE_CASE_LABEL_BY_VALUE[value]).filter(Boolean)
  if (labels.length === 0) return "How you'll use Cloudrive"
  if (labels.length === 1) return labels[0]
  if (labels.length === 2) return `${labels[0]}, ${labels[1]}`
  return `${labels[0]} +${labels.length - 1} more`
}

type UseCasesFormValues = {
  use_cases: string[]
  use_case_detail: string
}

type StepUseCasesProps = {
  defaultValues: UseCasesFormValues
  /** Receives the step's current values so going back never loses answers. */
  onBack: (values: UseCasesFormValues) => void
  onSubmit: (values: UseCasesFormValues) => void
}

export default function StepUseCases({ defaultValues, onBack, onSubmit }: StepUseCasesProps) {
  const form = useAppForm({
    defaultValues,
    validators: {
      onSubmit: UseCasesStepSchema,
      onChange: UseCasesStepSchema,
    },
    onSubmit: async ({ value }) => {
      onSubmit(value)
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
      <form.Field
        name="use_cases"
        children={(field) => {
          const isInvalid = field.state.meta.errors.length > 0

          const toggle = (value: string, checked: boolean) => {
            field.handleChange((prev) =>
              checked
                ? prev.includes(value)
                  ? prev
                  : [...prev, value]
                : prev.filter((item) => item !== value)
            )
          }

          return (
            <Field data-invalid={isInvalid}>
              <div
                role="group"
                aria-label="How will you use Cloudrive?"
                className="grid grid-cols-1 gap-3.5 sm:grid-cols-2"
              >
                {USE_CASE_OPTIONS.map((option) => {
                  const Icon = option.icon
                  const isChecked = field.state.value.includes(option.value)

                  return (
                    <Label
                      key={option.value}
                      className={cn(
                        'group relative flex min-h-[104px] cursor-pointer flex-col justify-center gap-[9px] rounded-[15px] border-[1.5px] border-[#D7E1EC] bg-white px-[18px] py-4 font-nunito font-normal sm:min-h-[117px]',
                        'transition-colors duration-150 hover:border-[#9EB7D4] hover:bg-[#F8FBFF]',
                        'has-[[data-state=checked]]:border-[#0078d4] has-[[data-state=checked]]:bg-[#F0F7FF]',
                        'dark:border-border dark:bg-[#131B2B] dark:hover:border-[#4C9EFF]/60 dark:hover:bg-[#182338]',
                        'dark:has-[[data-state=checked]]:border-[#4C9EFF] dark:has-[[data-state=checked]]:bg-[#14294A]',
                        'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#0078d4] has-[:focus-visible]:ring-offset-2 dark:has-[:focus-visible]:ring-[#7EC0FF] dark:has-[:focus-visible]:ring-offset-[#131B2B]'
                      )}
                    >
                      <Checkbox
                        checked={isChecked}
                        onCheckedChange={(checked) => toggle(option.value, checked === true)}
                        className="sr-only"
                      />

                      <span className="flex w-full items-center justify-between gap-3">
                        <Icon
                          aria-hidden="true"
                          className="size-[22px] shrink-0 text-[#445F7E] transition-colors group-has-[[data-state=checked]]:text-[#0069BF] dark:text-[#9FB0C9] dark:group-has-[[data-state=checked]]:text-[#7EC0FF]"
                        />
                        <span
                          aria-hidden="true"
                          className={cn(
                            'flex size-[19px] shrink-0 items-center justify-center rounded-[5px] border-[1.4px] border-[#B0BFD1] bg-white transition-colors',
                            'group-has-[[data-state=checked]]:border-[#0078d4] group-has-[[data-state=checked]]:bg-[#0078d4]',
                            'dark:border-[#6B7A93] dark:bg-[#0F1726] dark:group-has-[[data-state=checked]]:border-[#4C9EFF] dark:group-has-[[data-state=checked]]:bg-[#4C9EFF]'
                          )}
                        >
                          <Check
                            className="size-[14px] scale-0 text-white transition-transform duration-150 group-has-[[data-state=checked]]:scale-100 dark:text-[#081929]"
                            strokeWidth={2.75}
                          />
                        </span>
                      </span>

                      <span className="flex w-full flex-col gap-0.5">
                        <span className="text-[17px] leading-[1.4] font-extrabold text-[#0F172B] group-has-[[data-state=checked]]:text-[#005EA9] dark:text-[#EEF2F7] dark:group-has-[[data-state=checked]]:text-[#7EC0FF]">
                          {option.label}
                        </span>
                        <span className="text-[14px] leading-[1.4] font-semibold text-[#51647E] dark:text-[#9FB0C9]">
                          {option.description}
                        </span>
                      </span>
                    </Label>
                  )
                })}
              </div>
              {isInvalid && <FieldError errors={field.state.meta.errors} />}
            </Field>
          )
        }}
      />

      <form.Subscribe selector={(state) => state.values.use_cases}>
        {(useCases) =>
          useCases.includes('other') ? (
            <form.AppField
              name="use_case_detail"
              children={(field) => (
                <field.TextField
                  label="Tell us more"
                  placeholder="What are you planning to store?"
                />
              )}
            />
          ) : null
        }
      </form.Subscribe>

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
        <Button
          type="submit"
          radius="full"
          className="h-[50px] min-h-[44px] gap-3 bg-[#0078d4] px-[25px] font-nunito text-[16px] leading-[1.4] font-extrabold text-white shadow-none hover:bg-[#0069BF] active:bg-[#005EA9] dark:bg-[#4C9EFF] dark:text-[#081929] dark:hover:bg-[#7EC0FF]"
        >
          Continue
          <ArrowRight className="size-[18px]" aria-hidden="true" />
        </Button>
      </div>
    </form>
  )
}

export type { UseCasesFormValues }
