import { useAppForm } from '@cloudrive/shared/hooks'
import {
  LoadingRows,
  Switch,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import {
  IconBell,
  IconCalendarClock,
  IconCheck,
  IconDownload,
  IconFileText,
  IconLock,
  IconPencil,
  IconShare,
  IconUsers,
  IconWorld,
} from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'

import type { User } from '@/lib/api/models/user'

import { PageError } from '@/components/block/common/page-status'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { activeLinks } from '@/lib/api/queries/public-links'

import { SettingsActions } from './settings-actions'
import { OpenDrive, PublicLinkList } from './sharing-links'
import { resolveSharingPrefs, sameSharingPrefs, VALID_OPTIONS, validLabel } from './sharing-parts'

const options = [
  ['anyone_with_link', 'Allow anyone with the link', IconWorld, 'Public access'],
  ['allow_downloads', 'Allow downloads', IconDownload, 'Downloads'],
  ['require_password', 'Require a password', IconLock, 'Password protection'],
  ['show_file_names', 'Show file names', IconFileText, 'File names'],
  ['members_only', 'Limit sharing to members', IconUsers, 'Members only'],
  ['editors_reshare', 'Allow editors to reshare', IconShare, 'Editor resharing'],
  ['notify_shares', 'Notify me of new shares', IconBell, 'Share notifications'],
] as const

export default function SharingContent() {
  const { data, isLoading } = useSession()
  const user = data?.user
  const { orgId, wsId, workspace } = useWorkspaceContext()
  const members = useQuery(queries.organizations.members.all(orgId))
  const role = !members.isError && members.data?.data.find((m) => m.user_id === user?.id)?.role
  const manage = !!wsId && (role === 'owner' || role === 'admin')
  const links = useQuery({ ...activeLinks(wsId), enabled: manage })
  const hasLinks = manage && !!links.data?.length
  if (!user)
    return isLoading ? (
      <LoadingRows count={3} label="Loading settings…" />
    ) : (
      <PageError message="Could not load your sharing settings." />
    )
  return (
    <div className="@container font-nunito text-[15px] font-semibold text-[#14243d] [--muted-foreground:#465f7c] [--border:#dfe8f2] dark:text-foreground dark:[--muted-foreground:#afc1db] dark:[--border:#304158]">
      <div className="mx-auto max-w-[1140px] space-y-7 wrap-anywhere pt-2 pb-3 md:pt-[22px] [&_h2]:text-xl [&_h2]:leading-7 [&_h2]:font-extrabold">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[30px] leading-[42px] font-black tracking-tight max-sm:text-2xl">
              Sharing &amp; Links
            </h1>
            <p className="mt-[5px] text-[15.5px] leading-[22px] text-muted-foreground">
              Owners and admins can create links for 1, 7 or 30 days from a Google Drive file’s
              menu.
            </p>
          </div>
          {hasLinks && <OpenDrive />}
        </header>
        {members.isError && (
          <p role="alert">
            Could not check your sharing permissions.{' '}
            <button className="underline" onClick={() => void members.refetch()}>
              Try again
            </button>
          </p>
        )}
        {manage &&
          (links.isLoading ? (
            <LoadingRows count={2} label="Loading links…" />
          ) : links.isError ? (
            <p role="alert">
              Could not load links.{' '}
              <button className="underline" onClick={() => void links.refetch()}>
                Try again
              </button>
            </p>
          ) : (
            <PublicLinkList
              key={wsId}
              ws={wsId}
              name={workspace?.name || 'this workspace'}
              links={links.data ?? []}
              now={links.dataUpdatedAt}
            />
          ))}
        <SharingForm key={user.id} user={user} hasLinks={hasLinks} />
      </div>
    </div>
  )
}

function SharingForm({ user, hasLinks }: { user: User; hasLinks: boolean }) {
  const saved = resolveSharingPrefs(user.sharing_prefs)
  const save = useMutation(queries.user.updateMe())
  const form = useAppForm({
    defaultValues: saved,
    onSubmit: ({ value }) => {
      if (save.isPending || sameSharingPrefs(value, saved)) return
      save.mutate(
        {
          first_name: user.first_name,
          last_name: user.last_name ?? '',
          phone: user.phone ?? '',
          bio: user.bio ?? '',
          job_title: user.job_title ?? '',
          sharing_prefs: value,
        },
        { onSuccess: (updated) => form.reset(resolveSharingPrefs(updated.sharing_prefs)) }
      )
    },
  })
  const detail = hasLinks
    ? 'To end access before a link expires, revoke it above.'
    : 'Your preferences don’t change file access.'
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <h2 className="flex flex-wrap items-center gap-2.5">
        Sharing preferences{' '}
        <span className="rounded-md bg-[#edf3fa] px-2.5 text-[13px] leading-6 text-muted-foreground dark:bg-muted">
          For future use
        </span>
      </h2>
      <p className="mt-1 text-muted-foreground">
        Cloudrive saves these choices to your profile but doesn’t apply them to new or existing
        links yet.
      </p>
      <form.Subscribe selector={(s) => s.values}>
        {(draft) => {
          const changed = options
            .filter(([key]) => draft[key] !== saved[key])
            .map<string>((o) => o[3])
          if (draft.valid_days !== saved.valid_days) changed.push('Link expiration')
          return (
            <>
              <div className="mt-3 mb-7 grid gap-x-14 text-[15.5px] font-bold @min-[46rem]:grid-flow-col @min-[46rem]:grid-cols-2 @min-[46rem]:grid-rows-4 [&>label]:flex [&>label]:min-h-[62px] [&>label]:items-center [&>label]:gap-3.5 [&>label]:px-0.5 [&>label:not(:last-child)]:border-b @min-[46rem]:[&>label:nth-child(4)]:border-b-0 [&>label>svg]:size-5 [&>label>svg]:shrink-0 [&>label>svg]:text-muted-foreground">
                {options.map(([key, label, Icon]) => (
                  <label key={key} className="cursor-pointer">
                    <Icon stroke={1.7} aria-hidden />
                    {label}
                    <Switch
                      aria-label={label}
                      disabled={save.isPending}
                      checked={draft[key]}
                      onCheckedChange={(v) => {
                        save.reset()
                        form.setFieldValue(key, v)
                      }}
                      className="ml-auto h-[22px] w-10 data-[state=checked]:bg-[#0078d4] data-[state=unchecked]:bg-[#92a7bf] dark:data-[state=unchecked]:bg-slate-500"
                      thumbClassName="size-[18px] bg-white shadow-none data-[state=checked]:translate-x-5"
                    />
                  </label>
                ))}
                <label htmlFor="sharing-expiration">
                  <IconCalendarClock stroke={1.7} aria-hidden />
                  Link expiration
                  <Select
                    disabled={save.isPending}
                    value={String(draft.valid_days)}
                    onValueChange={(v) => {
                      const option = VALID_OPTIONS.find((o) => String(o.days) === v)
                      if (option) {
                        save.reset()
                        form.setFieldValue('valid_days', option.days)
                      }
                    }}
                  >
                    <SelectTrigger
                      id="sharing-expiration"
                      aria-label="Link expiration"
                      className="ml-auto h-[38px] w-[136px] rounded-[10px] border-[#cbdbee] font-bold shadow-none max-md:h-11 dark:border-input"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent
                      side="top"
                      align="end"
                      className="min-w-[180px] font-nunito [&_[role=option][data-state=checked]]:bg-accent [&_[role=option][data-state=checked]]:font-extrabold [&_[role=option][data-state=checked]]:text-primary"
                    >
                      {VALID_OPTIONS.map(({ days }) => (
                        <SelectItem key={days} value={String(days)}>
                          {validLabel(days)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
              </div>
              <SettingsActions
                status={save.status}
                changed={changed}
                submitLabel="Save preferences"
                idle={{ title: 'Preferences saved', detail, icon: <IconCheck size={17} /> }}
                editing={{
                  title: changed.length + ' unsaved change' + (changed.length === 1 ? '' : 's'),
                  icon: <IconPencil size={17} />,
                }}
                success={{ title: 'Preferences saved', detail }}
                error={{
                  title: 'Couldn’t save preferences',
                  detail: 'Your changes are still here. Try saving again.',
                }}
                cancel={() => {
                  form.reset(saved)
                  save.reset()
                }}
              />
            </>
          )
        }}
      </form.Subscribe>
    </form>
  )
}
