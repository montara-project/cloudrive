import { useAppForm } from '@cloudrive/shared/hooks'
import { LoadingRows, Switch } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  Activity,
  ArrowRight,
  Check,
  Database,
  FileText,
  Globe,
  Info,
  Link2,
  Pencil,
  Search,
  UserRound,
} from 'lucide-react'

import type { PrivacyPrefs, User } from '@/lib/api/models/user'

import cover from '@/assets/profile-cover.webp'
import { PageError } from '@/components/block/common/page-status'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { privacyChanges, privacyPayload, resolvePrivacyPrefs } from './privacy-parts'
import { SettingsActions } from './settings-actions'

const options = [
  [
    'show_profile',
    UserRound,
    'Show my profile to workspace members',
    'Include my name and profile details in the member list.',
  ],
  [
    'appear_in_search',
    Search,
    'Appear in search results',
    'Let people find my profile when they search for members.',
  ],
  [
    'share_activity',
    Activity,
    'Share activity status',
    'Show workspace members when I’m active in Cloudrive.',
  ],
  [
    'name_on_links',
    Link2,
    'Show my name on public links',
    'Include my name on files I share with a public link.',
  ],
] as const

const heading = 'text-xl leading-7 font-extrabold'
const link =
  'inline-flex items-center gap-2 text-[14.5px] font-extrabold text-[#006dc5] hover:underline dark:text-sky-300'

export default function PrivacyContent() {
  const { data, isLoading } = useSession()
  const { orgId, wsId } = useWorkspaceContext()
  return (
    <div className="@container font-nunito text-[15px] font-semibold text-[#14243d] [--muted-foreground:#526781] [--border:#dfe8f2] dark:text-foreground dark:[--muted-foreground:#afc1db] dark:[--border:#304158]">
      <div className="mx-auto max-w-[1140px] space-y-[27px] wrap-anywhere pt-2 pb-12 md:pt-[22px] md:pb-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[30px] leading-[42px] font-black tracking-tight max-sm:text-2xl">
              Privacy
            </h1>
            <p className="mt-[5px] text-[15.5px] leading-[22px] text-muted-foreground">
              Choose how you’d like to appear in workspaces and on public links.
            </p>
          </div>
          <Link
            to="/settings/account/profile"
            search={{ org: orgId, ws: wsId }}
            className={link + ' min-h-[42px] rounded-full border px-[18px] hover:bg-muted'}
          >
            <Pencil size={17} /> Edit profile
          </Link>
        </header>
        <p className="flex min-h-[57px] items-center gap-[11px] rounded-xl bg-[#eff6ff] px-[19px] py-3 font-bold text-[#26557e] dark:bg-sky-950 dark:text-sky-100">
          <Info className="size-[18px] shrink-0 text-primary" />
          Turn off profile visibility or member search to hide your name in member lists. Activity
          and public link preferences are saved for future use.
        </p>
        {data?.user ? (
          <PrivacyForm key={data.user.id} user={data.user} />
        ) : isLoading ? (
          <LoadingRows count={3} label="Loading settings…" />
        ) : (
          <PageError message="Could not load your privacy settings." />
        )}
      </div>
    </div>
  )
}

function PrivacyForm({ user }: { user: User }) {
  const { orgId, wsId } = useWorkspaceContext()
  const saved = resolvePrivacyPrefs(user.privacy_prefs)
  const save = useMutation(queries.user.updateMe())
  const form = useAppForm({
    defaultValues: saved,
    onSubmit: ({ value }) => {
      if (save.isPending || !privacyChanges(value, saved).length) return
      save.mutate(privacyPayload(user, value), {
        onSuccess: (updated) => form.reset(resolvePrivacyPrefs(updated.privacy_prefs)),
      })
    },
  })
  return (
    <form
      className="space-y-[27px]"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <div className="grid items-start gap-8 @min-[52rem]:grid-cols-[minmax(0,1fr)_min(35%,390px)] @min-[66rem]:gap-14">
        <div className="min-w-0 space-y-[26px]">
          {['Workspace visibility', 'Public links'].map((title, i) => (
            <section key={title}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className={heading}>{title}</h2>
                {i === 1 && (
                  <Link to="/settings/sharing" search={{ org: orgId, ws: wsId }} className={link}>
                    Manage links <ArrowRight size={16} />
                  </Link>
                )}
              </div>
              <div className="mt-[7px] divide-y">
                {(i ? options.slice(3) : options.slice(0, 3)).map(([key, Icon, label, detail]) => (
                  <form.AppField key={key} name={key}>
                    {(field) => (
                      <label
                        htmlFor={key}
                        className="flex min-h-[88px] cursor-pointer items-center gap-[17px] px-0.5 py-3 max-sm:gap-3 has-disabled:cursor-wait"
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
                          checked={field.state.value}
                          disabled={save.isPending}
                          onCheckedChange={(checked) => {
                            if (save.isSuccess || save.isError) save.reset()
                            field.handleChange(checked)
                          }}
                          className="h-[22px] w-10 data-[state=checked]:bg-[#0078d4] data-[state=unchecked]:bg-[#98aec8] dark:data-[state=unchecked]:bg-slate-500"
                          thumbClassName="size-[18px] bg-white shadow-none data-[state=checked]:translate-x-5"
                        />
                      </label>
                    )}
                  </form.AppField>
                ))}
              </div>
            </section>
          ))}
        </div>
        <form.Subscribe selector={(s) => s.values}>
          {(prefs) => <VisibilityPreview user={user} prefs={prefs} />}
        </form.Subscribe>
      </div>
      <div className="flex min-h-[52px] items-center gap-[17px] px-0.5">
        <Database className="size-[21px] shrink-0 text-muted-foreground" />
        <div>
          <h2 className="text-base leading-[22px] font-extrabold">Account data</h2>
          <p className="mt-1 text-[14.5px] leading-5 text-muted-foreground">
            Activity history, data export, ownership transfer and account deletion aren’t available
            yet.
          </p>
        </div>
      </div>
      <form.Subscribe selector={(s) => s.values}>
        {(value) => {
          const changed = privacyChanges(value, saved)
          const n = changed.length
          return (
            <SettingsActions
              changed={changed}
              status={save.status}
              submitLabel="Save preferences"
              idle={{ title: 'Preferences saved', icon: <Check size={16} /> }}
              editing={{
                title: n + ' unsaved ' + (n === 1 ? 'change' : 'changes'),
                icon: <Pencil size={16} />,
              }}
              success={{ title: 'Preferences saved' }}
              error={{
                title: 'Couldn’t save your privacy preferences',
                detail:
                  n === 1
                    ? 'Your change is still here. Try saving again.'
                    : 'Your ' +
                      ['two', 'three', 'four'][n - 2] +
                      ' changes are still here. Try saving again.',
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

function VisibilityPreview({ user, prefs }: { user: User; prefs: PrivacyPrefs }) {
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ').trim()
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
  const listed = prefs.show_profile && prefs.appear_in_search
  return (
    <aside className="min-w-0">
      <div className="mb-[15px] flex flex-wrap items-center gap-[9px]">
        <h2 className={heading}>Visibility preview</h2>
        <span className="rounded-lg bg-[#ecf3fb] px-2.5 py-1 text-xs font-extrabold text-muted-foreground dark:bg-muted">
          Example
        </span>
      </div>
      <div className="overflow-hidden rounded-2xl border bg-background shadow-[0_6px_24px_#00375a0d]">
        <img src={cover} alt="" className="h-[118px] w-full object-cover" />
        <div
          aria-hidden
          className="relative mx-auto -mt-[42px] grid size-20 place-items-center overflow-hidden rounded-full border-4 border-background bg-[#0b76cc] text-[26px] font-extrabold text-white shadow-md"
        >
          {prefs.show_profile ? (
            user.image ? (
              <img src={user.image} alt="" className="size-full object-cover" />
            ) : (
              initials
            )
          ) : (
            <UserRound />
          )}
        </div>
        <div className="px-5 pt-2 pb-[19px] text-center">
          <h3 className="text-[22px] leading-[30px] font-black">
            {prefs.show_profile ? name : 'Profile hidden'}
          </h3>
          {prefs.show_profile && user.job_title && (
            <p className="leading-[21px] font-bold text-muted-foreground">{user.job_title}</p>
          )}
        </div>
        <dl className="space-y-3 border-t px-[21px] py-4 text-sm leading-5">
          {(
            [
              [Search, 'Member search', listed ? 'Listed' : 'Not listed'],
              [Activity, 'Activity status', prefs.share_activity ? 'Visible' : 'Hidden'],
            ] as const
          ).map(([Icon, label, text]) => (
            <div key={label} className="flex items-center justify-between gap-2">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <Icon size={16} />
                {label}
              </dt>
              <dd className="font-extrabold">{text}</dd>
            </div>
          ))}
        </dl>
        <div className="flex min-h-[79px] items-center gap-[13px] border-t bg-[#f7f9fc] px-[21px] py-3 text-sm dark:bg-muted">
          <span className="grid size-[38px] shrink-0 place-items-center rounded-xl bg-red-50 text-red-600 dark:bg-red-950 dark:text-red-400">
            <FileText size={20} />
          </span>
          <div className="flex-1">
            <p className="text-[14.5px] font-extrabold">Launch brief.pdf</p>
            <p className="mt-1 text-muted-foreground">
              {prefs.name_on_links && name ? 'Shared by ' + name : 'Shared without a name'}
            </p>
          </div>
          <Globe className="size-4 shrink-0 text-muted-foreground" />
        </div>
      </div>
    </aside>
  )
}
