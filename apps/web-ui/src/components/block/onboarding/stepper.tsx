import { cn } from '@cloudrive/shared/lib'
import { Check } from 'lucide-react'

export type OnboardingStepItem = {
  title: string
  summary: string
}

type StepperProps = {
  steps: OnboardingStepItem[]
  /** Zero-based index of the active step. */
  current: number
  className?: string
}

/**
 * Responsive progress panel for the onboarding wizard: a compact segmented bar
 * on mobile, a four-column horizontal strip on tablet, and a vertical rail
 * with the cloud-folder illustration on desktop.
 */
export default function Stepper({ steps, current, className }: StepperProps) {
  const activeStep = steps[current]

  return (
    <aside
      className={cn(
        'relative flex flex-col overflow-hidden bg-[#EAF4FF] px-5 py-4 sm:px-8 sm:py-5 lg:gap-12 lg:px-9 lg:pt-[42px] lg:pb-[272px] dark:bg-[#0F1726]',
        className
      )}
    >
      <div className="relative z-10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <img
            src="/static/images/cloudrive.png"
            alt=""
            width={34}
            height={34}
            className="size-7 shrink-0 sm:size-[34px]"
          />
          <span className="font-nunito text-[20px] leading-[1.45] font-black text-[#0F172B] sm:text-[23px] dark:text-[#EEF2F7]">
            Cloudrive
          </span>
        </div>

        <span className="font-geist-mono text-[11px] font-semibold tracking-[1px] text-[#0069BF] uppercase lg:hidden dark:text-[#7EC0FF]">
          Step {current + 1} of {steps.length}
        </span>
      </div>

      <nav aria-label="Onboarding progress" className="relative z-10">
        {/* Mobile (< md): segmented progress bar + active step summary */}
        <div className="mt-3 md:hidden">
          <div
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={steps.length}
            aria-valuenow={current + 1}
            aria-label={`Step ${current + 1} of ${steps.length}: ${activeStep?.title ?? ''}`}
            className="flex items-center gap-1.5"
          >
            {steps.map((item, index) => (
              <span
                key={item.title}
                aria-hidden="true"
                className={cn(
                  'h-1.5 flex-1 rounded-full transition-colors duration-200',
                  index <= current
                    ? 'bg-[#0078d4] dark:bg-[#4C9EFF]'
                    : 'bg-[#C7DBEF] dark:bg-[#26324A]'
                )}
              />
            ))}
          </div>
          {activeStep && (
            <p className="mt-2 truncate font-nunito text-[13px] font-semibold text-[#51647E] dark:text-[#9FB0C9]">
              <span className="font-extrabold text-[#0069BF] dark:text-[#7EC0FF]">
                {activeStep.title}
              </span>
              {' · '}
              {activeStep.summary}
            </p>
          )}
        </div>

        {/* Tablet (md..lg): 4-column horizontal step strip */}
        <ol className="mt-4 hidden grid-cols-4 gap-3 md:grid lg:hidden">
          {steps.map((item, index) => {
            const isCompleted = index < current
            const isActive = index === current

            return (
              <li
                key={item.title}
                aria-current={isActive ? 'step' : undefined}
                className="flex min-w-0 items-center gap-2"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex size-7 shrink-0 items-center justify-center rounded-full font-nunito text-[13px] font-black transition-colors',
                    isCompleted &&
                      'border border-[#CDE7FF] bg-[#CDE7FF] text-[#0069BF] dark:border-[#183359] dark:bg-[#183359] dark:text-[#7EC0FF]',
                    isActive &&
                      'border border-[#EAF4FF] bg-[#0078d4] text-white dark:border-[#0F1726] dark:bg-[#4C9EFF] dark:text-[#081929]',
                    !isCompleted &&
                      !isActive &&
                      'border border-[#C3D7EB] bg-white text-[#51647E] dark:border-[#26324A] dark:bg-[#131B2B] dark:text-[#9FB0C9]'
                  )}
                >
                  {isCompleted ? <Check className="size-4" strokeWidth={2.5} /> : index + 1}
                </span>
                <span
                  className={cn(
                    'truncate font-nunito text-[14px] leading-[1.3] font-extrabold',
                    isActive && 'text-[#0069BF] dark:text-[#7EC0FF]',
                    isCompleted && 'text-[#0F172B] dark:text-[#EEF2F7]',
                    !isCompleted && !isActive && 'text-[#445C79] dark:text-[#9FB0C9]'
                  )}
                >
                  {item.title}
                </span>
              </li>
            )
          })}
        </ol>

        {/* Desktop (lg+): vertical step rail */}
        <ol className="hidden flex-col lg:flex">
          {steps.map((item, index) => {
            const isCompleted = index < current
            const isActive = index === current
            const isLast = index === steps.length - 1

            return (
              <li
                key={item.title}
                aria-current={isActive ? 'step' : undefined}
                className={cn('relative flex gap-3.5', isLast ? 'min-h-[46px]' : 'min-h-[78px]')}
              >
                {!isLast && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute top-10 left-4 h-8 w-0.5',
                      isCompleted
                        ? 'bg-[#60AFF1] dark:bg-[#4C9EFF]'
                        : 'bg-[#C7DBEF] dark:bg-[#26324A]'
                    )}
                  />
                )}

                <span
                  aria-hidden="true"
                  className={cn(
                    'relative z-10 flex size-[34px] shrink-0 items-center justify-center rounded-full font-nunito text-[15px] font-black transition-colors',
                    isCompleted &&
                      'border-[1.4px] border-[#CDE7FF] bg-[#CDE7FF] text-[#0069BF] dark:border-[#183359] dark:bg-[#183359] dark:text-[#7EC0FF]',
                    isActive &&
                      'border-[1.5px] border-[#EAF4FF] bg-[#0078d4] text-white dark:border-[#0F1726] dark:bg-[#4C9EFF] dark:text-[#081929]',
                    !isCompleted &&
                      !isActive &&
                      'border-[1.5px] border-[#C3D7EB] bg-white text-[#51647E] dark:border-[#26324A] dark:bg-[#131B2B] dark:text-[#9FB0C9]'
                  )}
                >
                  {isCompleted ? <Check className="size-[19px]" strokeWidth={2.5} /> : index + 1}
                </span>

                <div className="flex min-w-0 flex-col gap-0.5">
                  <span
                    className={cn(
                      'font-nunito text-[17px] leading-[1.4] font-extrabold',
                      isActive && 'text-[#0069BF] dark:text-[#7EC0FF]',
                      isCompleted && 'text-[#0F172B] dark:text-[#EEF2F7]',
                      !isCompleted && !isActive && 'text-[#445C79] dark:text-[#9FB0C9]'
                    )}
                  >
                    {item.title}
                  </span>
                  <span className="truncate font-nunito text-[14px] leading-[1.4] font-semibold text-[#51647E] dark:text-[#9FB0C9]">
                    {item.summary}
                  </span>
                </div>
              </li>
            )
          })}
        </ol>
      </nav>

      {/* Desktop bottom illustration faded smoothly into the sidebar surface */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-[268px] overflow-hidden [mask-image:linear-gradient(180deg,transparent_0%,transparent_10%,black_44%)] lg:block">
        <img
          src="/static/images/onboarding-cloud-folder.jpg"
          alt=""
          aria-hidden="true"
          width={328}
          height={268}
          fetchPriority="high"
          className="h-full w-full object-cover object-bottom dark:opacity-70 dark:brightness-75 dark:contrast-110"
        />
      </div>
    </aside>
  )
}
