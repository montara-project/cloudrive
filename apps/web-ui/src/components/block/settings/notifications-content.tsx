import { useAppForm } from '@cloudrive/shared/hooks'
import { LoadingRows, Switch } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import {
  Bell,
  CalendarDays,
  FolderInput,
  HardDrive,
  Link2,
  MailMinus,
  Megaphone,
} from 'lucide-react'

import type { User } from '@/lib/api/models/user'

import { PageError } from '@/components/block/common/page-status'
import { useSession } from '@/hooks/use-session'
import { queries } from '@/lib/api/queries'

import {
  frequencies,
  notificationPayload,
  preferenceSummary,
  resolvePrefs,
  topicGroups,
} from './notifications-parts'
import { SettingsActions } from './settings-actions'

const icons = {
  file_shared: FolderInput,
  link_opened: Link2,
  storage_alert: HardDrive,
  weekly_digest: CalendarDays,
  product_news: Megaphone,
}

export default function NotificationsContent() {
  const { data, isLoading } = useSession()
  return (
    <div className="@container font-nunito text-[15px] font-semibold text-[#14243d] [--muted-foreground:#526781] [--border:#dfe8f2] dark:text-foreground dark:[--muted-foreground:#afc1db] dark:[--border:#304158]">
      <div className="mx-auto max-w-[1140px] space-y-7 wrap-anywhere pt-2 pb-3 md:pt-[22px]">
        <header>
          <h1 className="text-[30px] leading-[42px] font-black tracking-tight max-sm:text-2xl">
            Notifications
          </h1>
          <p className="mt-[5px] text-[15.5px] leading-[22px] text-muted-foreground">
            Choose your topics and preferred email frequency.
          </p>
        </header>
        {data?.user ? (
          <NotificationsForm key={data.user.id} user={data.user} />
        ) : isLoading ? (
          <LoadingRows count={3} label="Loading settings…" />
        ) : (
          <PageError message="Could not load your notification preferences." />
        )}
      </div>
    </div>
  )
}

function NotificationsForm({ user }: { user: User }) {
  const saved = resolvePrefs(user.notification_prefs)
  const save = useMutation(queries.user.updateMe())
  const form = useAppForm({
    defaultValues: saved,
    onSubmit: ({ value }) => {
      if (save.isPending || !preferenceSummary(value, saved).changed.length) return
      save.mutate(notificationPayload(user, value), {
        onSuccess: (updated) => form.reset(resolvePrefs(updated.notification_prefs)),
      })
    },
  })

  function edit() {
    if (save.isSuccess || save.isError) save.reset()
  }

  return (
    <form
      className="space-y-7"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <div className="grid items-start gap-8 @min-[52rem]:grid-cols-[minmax(0,1fr)_min(34%,370px)] @min-[66rem]:gap-14 [&_legend]:text-xl [&_legend]:leading-7 [&_legend]:font-extrabold">
        <div className="min-w-0 space-y-[26px]">
          {topicGroups.map(({ title, topics }) => (
            <fieldset key={title} className="min-w-0">
              <legend>{title}</legend>
              <div className="mt-[7px] divide-y">
                {topics.map(([key, label, detail]) => {
                  const Icon = icons[key]
                  return (
                    <form.AppField key={key} name={key}>
                      {(field) => (
                        <label
                          htmlFor={key}
                          className="flex min-h-[84px] cursor-pointer items-center gap-[17px] px-0.5 py-3 max-sm:gap-3 has-disabled:cursor-wait"
                        >
                          <Icon
                            aria-hidden
                            className="size-[21px] shrink-0 text-muted-foreground"
                            strokeWidth={1.8}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block text-base leading-[22px] font-extrabold">
                              {label}
                            </span>
                            <span
                              id={key + '-detail'}
                              className="mt-1 block text-[14.5px] leading-5 text-muted-foreground"
                            >
                              {detail}
                            </span>
                          </span>
                          <Switch
                            id={key}
                            aria-label={label}
                            aria-describedby={key + '-detail'}
                            disabled={save.isPending}
                            checked={field.state.value}
                            onCheckedChange={(checked) => {
                              edit()
                              field.handleChange(checked)
                            }}
                            className="h-[22px] w-10 data-[state=checked]:bg-[#0078d4] data-[state=unchecked]:bg-[#92a7bf] dark:data-[state=unchecked]:bg-slate-500"
                            thumbClassName="size-[18px] bg-white shadow-none data-[state=checked]:translate-x-5"
                          />
                        </label>
                      )}
                    </form.AppField>
                  )
                })}
              </div>
            </fieldset>
          ))}
        </div>
        <div className="min-w-0">
          <form.AppField name="digest">
            {(field) => (
              <fieldset className="min-w-0" disabled={save.isPending}>
                <legend>Email frequency</legend>
                <div className="mt-[18px] divide-y overflow-hidden rounded-[15px] border border-[#cedff1] dark:border-border">
                  {frequencies.map(([digest, label, detail]) => (
                    <label
                      key={digest}
                      className="flex min-h-[82px] cursor-pointer items-center gap-3.5 px-5 py-3 hover:bg-muted/50 has-checked:bg-[#eef6ff] has-disabled:cursor-wait dark:has-checked:bg-[#163555]"
                    >
                      <input
                        type="radio"
                        name={field.name}
                        value={digest}
                        checked={field.state.value === digest}
                        onChange={() => {
                          edit()
                          field.handleChange(digest)
                        }}
                        aria-label={label}
                        aria-describedby={'digest-' + digest}
                        className="peer size-5 shrink-0 cursor-pointer appearance-none rounded-full border border-[#89a5c4] bg-clip-content p-[3px] checked:border-2 checked:border-[#0078d4] checked:bg-[#0078d4] forced-colors:appearance-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0078d4]"
                      />
                      <span className="peer-checked:text-[#006dc5] dark:peer-checked:text-sky-300">
                        <span className="block text-base leading-[22px] font-extrabold">
                          {label}
                        </span>
                        <span
                          id={'digest-' + digest}
                          className="mt-[3px] block text-[14.5px] leading-5 text-muted-foreground"
                        >
                          {detail}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </form.AppField>
          <div className="mt-[27px]">
            <h2 className="flex items-center gap-[9px] text-[15.5px] leading-[22px] font-extrabold">
              <MailMinus aria-hidden className="size-[18px] shrink-0 text-muted-foreground" />
              Email delivery is unavailable
            </h2>
            <p className="mt-[9px] text-[14.5px] leading-[22px] text-muted-foreground">
              You can save your preferences now. Cloudrive doesn’t send notification emails or
              digests yet.
            </p>
          </div>
        </div>
      </div>
      <form.Subscribe selector={(state) => state.values}>
        {(value) => {
          const { changed, selected } = preferenceSummary(value, saved)
          return (
            <SettingsActions
              changed={changed}
              status={save.status}
              submitLabel="Save preferences"
              idle={{ title: selected, detail: user.email, icon: <Bell className="size-4" /> }}
              success={{ title: 'Notification preferences saved', detail: selected }}
              error={{
                title: 'Couldn’t save notification preferences',
                detail: 'Your changes are still here. Try saving again.',
              }}
              cancel={() => {
                form.reset(saved)
                save.reset()
              }}
            />
          )
        }}
      </form.Subscribe>
    </form>
  )
}
