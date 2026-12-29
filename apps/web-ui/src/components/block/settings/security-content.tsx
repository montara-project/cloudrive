import { BusyLabel, Button, LoadingRows } from '@cloudrive/shared/ui'
import {
  IconBell,
  IconCheck,
  IconClock,
  IconDeviceDesktop,
  IconDevices,
  IconInfoCircle,
  IconKey,
  IconLogin,
  IconMail,
  IconReload,
  IconShieldCheck,
} from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { User } from '@/lib/api/models/user'

import cover from '@/assets/profile-cover.webp'
import { useSession, useSignOut } from '@/hooks/use-session'
import { authClient } from '@/lib/auth/client'
import { getAuthProviders } from '@/lib/auth/email-auth'

import { ChangePassword, securityButton } from './reset-password'

const step =
  'grid size-8 shrink-0 place-items-center rounded-full bg-[#e3f1ff] text-base text-[#0071cd] dark:bg-sky-950 dark:text-sky-300'
const success =
  'grid size-8 shrink-0 place-items-center rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'

export default function SecurityContent() {
  const session = useSession()
  const providers = useQuery({ queryKey: ['auth/providers'], queryFn: getAuthProviders })
  const user = session.data?.user
  return (
    <div className="@container font-nunito text-[15px] font-semibold text-[#14243d] [--muted-foreground:#465f7c] [--border:#dfe8f2] dark:text-foreground dark:[--muted-foreground:#afc1db] dark:[--border:#304158]">
      <div className="mx-auto max-w-[1140px] space-y-7 wrap-anywhere pt-2 pb-3 md:pt-[22px]">
        {session.isPending || providers.isPending ? (
          <LoadingRows label="Loading settings…" count={3} />
        ) : !user ? (
          <p role="alert">Could not load your session.</p>
        ) : providers.isError ? (
          <p role="alert">
            Could not load security settings.{' '}
            <Button variant="ghost" onClick={() => void providers.refetch()}>
              Retry
            </Button>
          </p>
        ) : (
          <SecurityPanel key={user.id} user={user} available={!!providers.data?.password_reset} />
        )}
      </div>
    </div>
  )
}

function SecurityPanel({ user, available }: { user: User; available: boolean }) {
  const [changed, setChanged] = useState(false)
  const { signOut, isSigningOut } = useSignOut()
  return (
    <>
      <header>
        <h1 className="text-[30px] leading-[42px] font-black tracking-tight max-sm:text-2xl">
          Security
        </h1>
        <p className="mt-[5px] text-[15.5px] leading-[22px] text-muted-foreground">
          {available && !changed
            ? 'Change the password you use to sign in to Cloudrive.'
            : 'Review your sign-in details and security options.'}
        </p>
      </header>
      <div className="grid items-start gap-8 @min-[52rem]:grid-cols-[minmax(0,1fr)_min(34%,370px)] @min-[66rem]:gap-14 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-3 [&_h2]:text-xl [&_h2]:leading-8 [&_h2]:font-extrabold">
        <div className="min-w-0">
          {changed ? (
            <section className="space-y-4">
              <h2 role="status">
                <span className={success + ' size-9'}>
                  <IconCheck className="size-5" />
                </span>
                Password changed
              </h2>
              <p className="text-muted-foreground">
                Use your new password the next time you sign in to Cloudrive.
              </p>
              <Button
                className={securityButton}
                disabled={isSigningOut}
                onClick={() => void signOut()}
              >
                <IconLogin />
                Continue to sign in
              </Button>
            </section>
          ) : available ? (
            <PasswordSteps email={user.email} complete={() => setChanged(true)} />
          ) : (
            <Unavailable />
          )}
        </div>
        <SignedInAccount user={user} available={available} />
      </div>
    </>
  )
}

function PasswordSteps({ email, complete }: { email: string; complete: () => void }) {
  const request = useMutation({
    mutationFn: async () => {
      const { error } = await authClient.requestPasswordReset({ email })
      if (error) throw error
    },
  })
  const requested = request.isSuccess
  return (
    <>
      <section className="space-y-[19px] border-b pb-[30px]">
        <h2 aria-live="polite">
          {requested ? (
            <>
              <span className={success}>
                <IconCheck className="size-5" />
              </span>
              Reset link requested
            </>
          ) : (
            <>
              <span className={step}>1</span>Get a reset link
            </>
          )}
        </h2>
        <p className="text-muted-foreground">
          {requested
            ? 'If your account uses a password, check your inbox. Open the link or paste it below.'
            : 'If your account uses a password, we’ll email a one-time link to your sign-in address.'}
        </p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 min-h-11">
          <Button
            className={
              requested
                ? 'rounded-full shadow-none border-border px-4 h-10 max-md:h-11 font-bold'
                : securityButton
            }
            variant={requested ? 'outline' : 'primary'}
            disabled={request.isPending}
            onClick={() => request.mutate()}
          >
            {request.isPending ? (
              <BusyLabel>Requesting…</BusyLabel>
            ) : requested ? (
              <>
                <IconReload />
                Request another link
              </>
            ) : (
              <>
                <IconMail />
                Request reset link
              </>
            )}
          </Button>
          <span className="inline-flex gap-2 items-center text-sm font-bold text-muted-foreground">
            <IconClock className="size-4" />
            Expires in 1 hour
          </span>
        </div>
        {request.isError && (
          <p role="alert" className="text-destructive">
            Could not request a reset link. Try again.
          </p>
        )}
      </section>
      <section className="pt-[30px] space-y-6">
        <h2>
          <span className={step + (requested ? ' bg-[#0078d4]! text-white!' : '')}>2</span>Set a new
          password
        </h2>
        <ChangePassword onChanged={complete} />
      </section>
    </>
  )
}

function Unavailable() {
  return (
    <section>
      <h2>
        <span className="grid size-9 place-items-center rounded-full bg-muted text-muted-foreground">
          <IconKey className="size-5" />
        </span>
        Password reset unavailable
      </h2>
      <p className="text-muted-foreground mt-4 mb-[30px]">
        This server doesn’t support password resets by email.
      </p>
      <ul>
        {(
          [
            [IconShieldCheck, 'Two-factor authentication'],
            [IconDevices, 'Other device sessions'],
            [IconBell, 'Security alerts'],
          ] as const
        ).map(([Icon, title]) => (
          <li
            key={title}
            className="flex items-center flex-wrap gap-x-3 gap-y-1 min-h-[66px] border-t py-3"
          >
            <Icon className="size-5 text-muted-foreground" />
            <span className="font-bold mr-auto">{title}</span>
            <span className="text-sm text-muted-foreground">Unavailable</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function SignedInAccount({ user, available }: { user: User; available: boolean }) {
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ').trim() || user.email
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')
  return (
    <aside className="min-w-0 space-y-4">
      <h2>Signed-in account</h2>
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
        <div className="px-5 pt-3 pb-[22px] text-center">
          <h3 className="text-[22px] leading-8 font-black tracking-tight">{name}</h3>
          {name !== user.email && (
            <p className="mt-1 text-[13px] text-muted-foreground">{user.email}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t px-5 py-4 font-bold text-sm">
          <IconDeviceDesktop className="size-[18px] text-muted-foreground" />
          This browser
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-extrabold bg-emerald-500/10 text-emerald-800 dark:text-emerald-300">
            <span className="size-1.5 rounded-full bg-emerald-600" />
            Signed in
          </span>
        </div>
      </div>
      {available && (
        <div className="pt-3">
          <h3 className="flex items-center gap-2 font-extrabold">
            <IconInfoCircle className="size-4 text-muted-foreground" />
            Other security settings
          </h3>
          <p className="mt-3 text-sm leading-[22px] text-muted-foreground">
            Two-factor authentication, other device sessions, and security alert settings are
            currently unavailable.
          </p>
        </div>
      )}
    </aside>
  )
}
