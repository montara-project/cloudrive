import { useEffect, useRef, useState } from 'react'

import { setWizardFinalStepActive } from './onboarding-phase'
import StepOrganization, { type OrgFormValues } from './step-organization'
import StepReferral, { REFERRAL_LABEL_BY_VALUE, type ReferralFormValues } from './step-referral'
import StepUseCases, { formatUseCasesSummary, type UseCasesFormValues } from './step-use-cases'
import StepWorkspace from './step-workspace'
import Stepper, { type OnboardingStepItem } from './stepper'

const HEADINGS = [
  'Where did you hear about Cloudrive?',
  'How will you use Cloudrive?',
  'Create your organization',
  'Create your workspace',
] as const

const SUBHEADINGS = [
  'Choose the first place you heard about us.',
  'Select all that apply. You can change your choices later.',
  'Your organization groups workspaces, members and storage.\nYou can invite your team after setup.',
  'Workspaces hold your storage accounts and S3 gateways. You can add more later.',
] as const

/**
 * The first-run wizard for users without any organization: two required
 * survey steps, then the organization that lifts the onboarding gate, then
 * its first workspace. Each step keeps its own form; submitted values live
 * here so going back never loses an answer. There is no Back from the final
 * step because the organization already exists by then.
 */
export default function OnboardingWizard() {
  const [step, setStep] = useState(0)
  const [referral, setReferral] = useState<ReferralFormValues>({
    referral_source: '',
    referral_source_detail: '',
  })
  const [useCases, setUseCases] = useState<UseCasesFormValues>({
    use_cases: [],
    use_case_detail: '',
  })
  const [organization, setOrganization] = useState<OrgFormValues>({
    name: '',
    slug: '',
    logo: '',
  })
  const [organizationId, setOrganizationId] = useState<string | null>(null)

  const headingRef = useRef<HTMLHeadingElement>(null)

  // Step changes swap the whole panel — move focus to the heading so screen
  // readers and keyboard users start from the top of the new step.
  useEffect(() => {
    headingRef.current?.focus()
  }, [step])

  // From the workspace step on, the gate would see the fresh organization and
  // bounce to the dashboard mid-wizard — tell it to hold off (set
  // synchronously in onCreated so it lands before the organizations refetch),
  // and release the flag when the wizard unmounts.
  useEffect(() => {
    return () => setWizardFinalStepActive(false)
  }, [])

  const stepItems: OnboardingStepItem[] = [
    {
      title: 'Welcome',
      summary:
        step > 0 && referral.referral_source
          ? (REFERRAL_LABEL_BY_VALUE[referral.referral_source] ?? 'How you found us')
          : 'How you found us',
    },
    {
      title: 'Your goals',
      summary:
        step > 1 && useCases.use_cases.length > 0
          ? formatUseCasesSummary(useCases.use_cases)
          : "How you'll use Cloudrive",
    },
    {
      title: 'Organization',
      summary: step > 2 && organization.name ? organization.name : 'Set up your organization',
    },
    {
      title: 'Workspace',
      summary: 'Create your first workspace',
    },
  ]

  const orgName = organization.name.trim()
  const orgSentenceEnd = orgName.endsWith('.') ? orgName : `${orgName}.`
  const workspaceSubheading = orgName
    ? `This workspace will hold storage accounts and S3 gateways for ${orgSentenceEnd}\nYou can create more workspaces later.`
    : 'This workspace will hold your storage accounts and S3 gateways.\nYou can create more workspaces later.'

  const subheading = step === 3 ? workspaceSubheading : SUBHEADINGS[step]

  const survey = { ...referral, ...useCases }

  return (
    <div className="grid w-full max-w-[1088px] grid-cols-1 overflow-hidden rounded-[22px] border border-[#DDE6F0] bg-white font-nunito shadow-[0_18px_54px_#203F6719] sm:rounded-[26px] lg:min-h-[688px] lg:grid-cols-[328px_1fr] dark:border-border dark:bg-card dark:shadow-[0_18px_54px_#0000004d]">
      <Stepper steps={stepItems} current={step} />

      <div className="flex min-w-0 flex-col px-5 py-6 wrap-anywhere sm:px-8 sm:py-8 lg:px-[52px] lg:pt-[46px] lg:pb-[40px]">
        {/* key={step} retriggers the enter animation on every step change */}
        <div
          key={step}
          className="animate-in fade-in-0 slide-in-from-bottom-1 motion-reduce:animate-none flex flex-1 flex-col gap-7 duration-300"
        >
          <div className="flex flex-col gap-2">
            <p className="hidden font-geist-mono text-[12px] leading-[1.4] font-semibold tracking-[1.1px] text-[#0069BF] uppercase lg:block dark:text-[#7EC0FF]">
              Step {step + 1} of {stepItems.length}
            </p>
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="font-nunito text-[26px] leading-[1.25] font-black tracking-[-0.6px] text-[#0F172B] focus:outline-none sm:text-[32px] sm:tracking-[-0.8px] dark:text-[#EEF2F7]"
            >
              {HEADINGS[step]}
            </h1>
            <p
              className={
                step === 2 || step === 3
                  ? 'font-nunito text-[15px] leading-[1.4] font-semibold text-[#51647E] sm:text-[16px] sm:whitespace-pre-line dark:text-[#9FB0C9]'
                  : 'font-nunito text-[15px] leading-[1.4] font-semibold text-[#51647E] sm:text-[16px] dark:text-[#9FB0C9]'
              }
            >
              {subheading}
            </p>
          </div>

          {step === 0 && (
            <StepReferral
              defaultValues={referral}
              onSubmit={(values) => {
                setReferral(values)
                setStep(1)
              }}
            />
          )}

          {step === 1 && (
            <StepUseCases
              defaultValues={useCases}
              onBack={(values) => {
                setUseCases(values)
                setStep(0)
              }}
              onSubmit={(values) => {
                setUseCases(values)
                setStep(2)
              }}
            />
          )}

          {step === 2 && (
            <StepOrganization
              survey={survey}
              defaultValues={organization}
              onBack={(values) => {
                setOrganization(values)
                setStep(1)
              }}
              onCreated={(id, values) => {
                setWizardFinalStepActive(true)
                setOrganization(values)
                setOrganizationId(id)
                setStep(3)
              }}
            />
          )}

          {step === 3 && organizationId && <StepWorkspace orgId={organizationId} />}
        </div>
      </div>
    </div>
  )
}
