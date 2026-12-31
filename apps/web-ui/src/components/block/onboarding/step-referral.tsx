import type { ComponentType } from 'react'

import { Icons } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { cn } from '@cloudrive/shared/lib'
import { Button, Field, FieldError, Label, RadioGroup, RadioGroupItem } from '@cloudrive/shared/ui'
import { ArrowRight, Ellipsis, MessagesSquare, Search, Share2, Users } from 'lucide-react'

import { ReferralStepSchema } from '@/lib/api/dtos/onboarding/schema'

type ReferralOption = {
  value: string
  label: string
  description: string
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>
}

const REFERRAL_OPTIONS: ReferralOption[] = [
  {
    value: 'search_engine',
    label: 'Search engine',
    description: 'Google, Bing or DuckDuckGo',
    icon: Search,
  },
  {
    value: 'social_media',
    label: 'Social media',
    description: 'X, LinkedIn or Instagram',
    icon: Share2,
  },
  {
    value: 'recommendation',
    label: 'Friend or colleague',
    description: 'A personal recommendation',
    icon: Users,
  },
  {
    value: 'community',
    label: 'Online community',
    description: 'Reddit, Discord or a forum',
    icon: MessagesSquare,
  },
  {
    value: 'github',
    label: 'GitHub',
    description: 'The project or its documentation',
    icon: Icons.github,
  },
  {
    value: 'other',
    label: 'Other',
    description: 'Somewhere else',
    icon: Ellipsis,
  },
]

export const REFERRAL_LABEL_BY_VALUE: Record<string, string> = Object.fromEntries(
  REFERRAL_OPTIONS.map((option) => [option.value, option.label])
)

type ReferralFormValues = {
  referral_source: string
  referral_source_detail: string
}

type StepReferralProps = {
  defaultValues: ReferralFormValues
  onSubmit: (values: ReferralFormValues) => void
}

export default function StepReferral({ defaultValues, onSubmit }: StepReferralProps) {
  const form = useAppForm({
    defaultValues,
    validators: {
      onSubmit: ReferralStepSchema,
      onChange: ReferralStepSchema,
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
        name="referral_source"
        children={(field) => {
          const isInvalid = field.state.meta.errors.length > 0

          return (
            <Field data-invalid={isInvalid}>
              <RadioGroup
                aria-label="Where did you hear about Cloudrive?"
                value={field.state.value}
                onValueChange={(value) => field.handleChange(value)}
                className="grid grid-cols-1 gap-3.5 sm:grid-cols-2"
              >
                {REFERRAL_OPTIONS.map((option) => {
                  const Icon = option.icon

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
                      <RadioGroupItem value={option.value} className="sr-only" />

                      <span className="flex w-full items-center justify-between gap-3">
                        <Icon
                          aria-hidden="true"
                          className={cn(
                            'size-[22px] shrink-0 transition-colors',
                            option.value === 'github'
                              ? 'text-[#405876] dark:text-[#9FB0C9]'
                              : 'text-[#445F7E] dark:text-[#9FB0C9]',
                            'group-has-[[data-state=checked]]:text-[#0069BF] dark:group-has-[[data-state=checked]]:text-[#7EC0FF]'
                          )}
                        />
                        <span
                          aria-hidden="true"
                          className={cn(
                            'flex size-[19px] shrink-0 items-center justify-center rounded-full border-[1.5px] border-[#B0BFD1] bg-white transition-colors',
                            'group-has-[[data-state=checked]]:border-[#0078d4]',
                            'dark:border-[#6B7A93] dark:bg-[#0F1726] dark:group-has-[[data-state=checked]]:border-[#4C9EFF]'
                          )}
                        >
                          <span className="size-[9px] scale-0 rounded-full bg-[#0078d4] transition-transform duration-150 group-has-[[data-state=checked]]:scale-100 dark:bg-[#4C9EFF]" />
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
              </RadioGroup>
              {isInvalid && <FieldError errors={field.state.meta.errors} />}
            </Field>
          )
        }}
      />

      <form.Subscribe selector={(state) => state.values.referral_source}>
        {(referralSource) =>
          referralSource === 'other' ? (
            <form.AppField
              name="referral_source_detail"
              children={(field) => (
                <field.TextField
                  label="Tell us more"
                  placeholder="e.g. A blog post, a newsletter..."
                />
              )}
            />
          ) : null
        }
      </form.Subscribe>

      <div className="mt-auto flex flex-wrap items-center justify-end border-t border-[#E2E8F0] pt-[22px] dark:border-border">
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

export type { ReferralFormValues }
