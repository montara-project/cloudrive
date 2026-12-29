import { useQuery } from '@tanstack/react-query'

import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { plural } from './dashboard-model'

/**
 * The dashboard's opening panel: who is signed in, what the workspace is
 * connected to, and the two write actions. The actions are injected so the
 * page owns the upload queue and the folder prompt while this stays a header.
 */
export default function WelcomeHeader({ actions }: { actions?: React.ReactNode }) {
  const { data: session } = useSession()
  const { organization, workspace, wsId } = useWorkspaceContext()
  const summary = useQuery(queries.storageAccounts.summary(wsId))
  const firstName = session?.user.first_name

  const accounts = summary.data?.accounts_total
  const providerCount = new Set(
    summary.data?.by_provider.filter((entry) => entry.count > 0).map((entry) => entry.provider_id)
  ).size
  const scope = workspace && workspace.name !== organization?.name ? workspace.name : ''
  const connected = accounts
    ? `Your ${scope ? scope + ' workspace' : 'workspace'} connects ${
        accounts === 1 ? 'one storage account' : plural(accounts, 'storage account')
      }${providerCount ? ` across ${plural(providerCount, 'provider')}` : ''}.`
    : 'Connect a storage account to browse your files without moving them.'

  return (
    <section className="relative isolate flex min-h-40 items-center overflow-hidden rounded-2xl bg-[#EFF6FF] dark:bg-[#101D31]">
      <div className="relative z-10 flex min-w-0 flex-col gap-2 py-7 pr-4 pl-6 md:pl-8">
        <h1 className="font-nunito text-[26px] leading-[1.25] font-extrabold tracking-tight text-[#0F172B] wrap-anywhere sm:text-[28px] dark:text-[#EEF2F7]">
          {firstName ? `Welcome back, ${firstName}` : 'Welcome back'}
        </h1>
        <p className="max-w-[46ch] text-[15px] leading-[1.45] font-semibold text-[#49607B] wrap-anywhere dark:text-[#9FB0C9]">
          {connected}
        </p>
        {actions && <div className="mt-2.5 flex flex-wrap items-center gap-3">{actions}</div>}
      </div>
      <img
        src="/static/images/dashboard-linked-accounts.jpg"
        alt=""
        aria-hidden="true"
        width={1632}
        height={656}
        fetchPriority="high"
        className="pointer-events-none absolute inset-y-0 right-0 hidden h-full w-auto max-w-[46%] object-cover object-left [mask-image:linear-gradient(90deg,transparent,black_18%)] sm:block dark:opacity-45 dark:[filter:saturate(.85)_brightness(.75)]"
      />
    </section>
  )
}
