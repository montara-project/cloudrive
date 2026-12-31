import {
  IconArrowRight,
  IconBuilding,
  IconCalendar,
  IconShieldCheck,
  IconStack2,
} from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'

import type { User } from '@/lib/api/models/user'

import cover from '@/assets/profile-cover.webp'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import type { ProfileDraft } from './profile-model'

export function ProfilePreview({ user, value }: { user: User; value: ProfileDraft }) {
  const { organization, workspace, orgId, wsId } = useWorkspaceContext()
  const name = value.name.trim() || 'Your name'
  const initials = (value.name.trim() || user.email)
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')
  const membership = [
    [IconBuilding, 'Organization', organization?.name],
    [IconStack2, 'Workspace', workspace?.name || workspace?.slug],
    [
      IconCalendar,
      'Member since',
      user.created_at &&
        new Date(user.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
    ],
  ] as const

  return (
    <aside className="min-w-0 space-y-[19px]" aria-label="Profile preview">
      <h2>Profile preview</h2>
      <div className="overflow-hidden rounded-2xl border bg-background shadow-[0_6px_24px_#00375a0d]">
        <img className="h-[148px] w-full object-cover" src={cover} alt="" />
        <div
          aria-hidden
          className="relative mx-auto -mt-[46px] grid size-[92px] place-items-center overflow-hidden rounded-full border-[5px] border-background bg-[#0b76cc] text-[30px] font-extrabold text-white shadow-[0_3px_8px_#00375a14]"
        >
          {user.image ? (
            <img className="size-full object-cover" src={user.image} alt="" />
          ) : (
            initials
          )}
        </div>
        <div className="px-6 pt-3 pb-6 text-center">
          <h3 className="text-2xl leading-[34px] font-black tracking-tight">{name}</h3>
          {value.job_title.trim() && (
            <p className="font-bold text-muted-foreground leading-[21px]">{value.job_title}</p>
          )}
          {value.bio.trim() && (
            <p className="mt-4 whitespace-pre-line text-[14.5px] leading-[22px] text-[#405a78] dark:text-muted-foreground">
              {value.bio}
            </p>
          )}
        </div>
        <dl className="space-y-[17px] border-t px-6 pt-[22px] pb-6 text-sm leading-5">
          {membership.map(([Icon, label, text]) => (
            <div key={label} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
              <dt className="inline-flex items-center gap-2 text-muted-foreground">
                <Icon className="size-[17px]" />
                {label}
              </dt>
              <dd className="min-w-0 flex-1 basis-20 text-right font-extrabold">{text || '—'}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="flex gap-[11px] px-1 pt-2 text-sm text-muted-foreground">
        <IconShieldCheck className="size-5 shrink-0" />
        <div>
          <p>Control who can see your profile in the workspace.</p>
          <Link
            to="/settings/privacy"
            search={{ org: orgId, ws: wsId }}
            className="mt-1.5 inline-flex items-center gap-1 rounded font-extrabold text-[#0067bb] hover:underline dark:text-sky-300"
          >
            Privacy settings <IconArrowRight className="size-4" />
          </Link>
        </div>
      </div>
    </aside>
  )
}
