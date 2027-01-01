import { useAppForm } from '@cloudrive/shared/hooks'
import { Input, LoadingRows, Textarea } from '@cloudrive/shared/ui'
import { IconLock, IconMail, IconPhone } from '@tabler/icons-react'
import { useMutation } from '@tanstack/react-query'

import type { User } from '@/lib/api/models/user'

import { PageError } from '@/components/block/common/page-status'
import { useSession } from '@/hooks/use-session'
import { queries } from '@/lib/api/queries'

import { changedFields, profileDraft, profilePayload } from './profile-model'
import { ProfilePreview } from './profile-parts'
import { SettingsActions } from './settings-actions'

const control =
  'h-[46px] rounded-[10px] border-[#cbdbee] bg-background px-[14px] text-base leading-[23px] font-semibold text-inherit shadow-none placeholder:text-[#5b7190] focus:border-[#0078d4] focus:outline-1 focus:outline-[#0078d4] focus-visible:border-[#0078d4] focus-visible:ring-2 focus-visible:ring-[#0078d4]/15 md:text-[15px] dark:border-input dark:placeholder:text-muted-foreground'
const icon =
  'pointer-events-none absolute top-1/2 left-[15px] size-[18px] -translate-y-1/2 text-muted-foreground'

export default function ProfileContent() {
  const { data, isLoading } = useSession()
  return (
    <div className="@container font-nunito text-[15px] font-semibold text-[#14243d] [--muted-foreground:#526781] [--border:#dfe8f2] dark:text-foreground dark:[--muted-foreground:#afc1db] dark:[--border:#304158]">
      <div className="mx-auto max-w-[1140px] space-y-7 wrap-anywhere pt-2 pb-3 md:pt-[22px]">
        <header>
          <h1 className="text-[30px] leading-[42px] font-black tracking-tight max-sm:text-2xl">
            Profile
          </h1>
          <p className="mt-[5px] text-[15.5px] leading-[22px] text-muted-foreground">
            Edit your details and preview your workspace profile.
          </p>
        </header>
        {data?.user ? (
          <ProfileForm key={data.user.id} user={data.user} />
        ) : isLoading ? (
          <LoadingRows label="Loading settings…" count={3} />
        ) : (
          <PageError message="Could not load your profile." />
        )}
      </div>
    </div>
  )
}

function ProfileForm({ user }: { user: User }) {
  const saved = profileDraft(user)
  const save = useMutation(queries.user.updateMe())
  const form = useAppForm({
    defaultValues: saved,
    onSubmit: ({ value }) => {
      if (save.isPending || !value.name.trim() || !changedFields(value, saved).length) return
      save.mutate(profilePayload(value, user), {
        onSuccess: (updated) => form.reset(profileDraft(updated)),
      })
    },
  })

  return (
    <div className="grid items-start gap-8 @min-[52rem]:grid-cols-[minmax(0,1fr)_min(34%,370px)] @min-[66rem]:gap-14 [&_h2]:text-xl [&_h2]:leading-7 [&_h2]:font-extrabold">
      <form
        className="min-w-0 space-y-6 [&_label]:flex [&_label]:flex-col [&_label]:gap-2 [&_label]:leading-[21px] [&_label]:font-bold"
        onSubmit={(event) => {
          event.preventDefault()
          void form.handleSubmit()
        }}
        onChange={() => {
          if (save.isError || save.isSuccess) save.reset()
        }}
      >
        <fieldset disabled={save.isPending} className="min-w-0 space-y-[19px]">
          <h2>Personal details</h2>
          <form.AppField name="name">
            {(field) => (
              <label htmlFor="profile-name">
                Full name
                <Input
                  id="profile-name"
                  name={field.name}
                  autoComplete="name"
                  required
                  aria-invalid={!field.state.value.trim()}
                  placeholder="Your name"
                  className={control}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                />
                {!field.state.value.trim() && (
                  <span className="text-sm text-destructive">Enter your full name.</span>
                )}
              </label>
            )}
          </form.AppField>
          <form.AppField name="job_title">
            {(field) => (
              <label htmlFor="profile-job_title">
                Job title
                <Input
                  id="profile-job_title"
                  name={field.name}
                  autoComplete="organization-title"
                  placeholder="Add a job title"
                  className={control}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                />
              </label>
            )}
          </form.AppField>
          <form.AppField name="bio">
            {(field) => (
              <label htmlFor="profile-bio">
                Bio
                <Textarea
                  id="profile-bio"
                  name={field.name}
                  placeholder="A line about you"
                  className={control + ' h-[102px] min-h-[102px] resize-y py-3'}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                />
              </label>
            )}
          </form.AppField>
        </fieldset>
        <fieldset disabled={save.isPending} className="min-w-0 space-y-[19px] border-t pt-6">
          <h2>Contact details</h2>
          <label htmlFor="profile-email">
            <span className="flex flex-wrap items-center justify-between gap-1">
              Sign-in email
              <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                <IconLock className="size-4" /> Read-only
              </span>
            </span>
            <span className="relative">
              <IconMail className={icon} />
              <Input
                id="profile-email"
                aria-label="Sign-in email"
                readOnly
                type="email"
                value={user.email}
                className={
                  control +
                  ' pl-[41px] text-muted-foreground [&[readonly]]:cursor-text [&[readonly]]:bg-[#f5f8fc] dark:[&[readonly]]:bg-muted'
                }
              />
            </span>
          </label>
          <form.AppField name="phone">
            {(field) => (
              <label htmlFor="profile-phone">
                <span>
                  Phone number{' '}
                  <span className="ml-1 text-sm font-semibold text-muted-foreground">
                    (optional)
                  </span>
                </span>
                <span className="relative">
                  <IconPhone className={icon} />
                  <Input
                    id="profile-phone"
                    name={field.name}
                    type="tel"
                    autoComplete="tel"
                    placeholder="+62 800 0000 0000"
                    className={control + ' pl-[41px]'}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                  />
                </span>
              </label>
            )}
          </form.AppField>
        </fieldset>
        <form.Subscribe selector={(state) => state.values}>
          {(value) => (
            <SettingsActions
              submitLabel="Save changes"
              idle={{ title: 'No changes yet', detail: 'Edit a field to update your profile.' }}
              success={{ title: 'Profile saved' }}
              error={{ title: 'Couldn’t save your profile', detail: 'Your edits are still here.' }}
              changed={changedFields(value, saved)}
              valid={!!value.name.trim()}
              status={save.status}
              cancel={() => {
                form.reset(saved)
                save.reset()
              }}
            />
          )}
        </form.Subscribe>
      </form>
      <form.Subscribe selector={(state) => state.values}>
        {(value) => <ProfilePreview user={user} value={value} />}
      </form.Subscribe>
    </div>
  )
}
