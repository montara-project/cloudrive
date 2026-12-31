import { Button } from '@cloudrive/shared/ui'
import { IconCopy, IconExternalLink } from '@tabler/icons-react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { useSession } from '@/hooks/use-session'

import { canShowSetup, providerGuide } from './provider-guides'

function RedirectURL({ url }: { url: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Redirect URL copied')
    } catch {
      toast.error('Copy failed. Select the redirect URL and copy it manually.')
    }
  }
  return (
    <div className="space-y-1">
      <p className="font-medium">Redirect URL</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 select-all text-xs">{url}</code>
        <Button type="button" size="sm" variant="outline" onClick={copy}>
          <IconCopy /> Copy
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Use this exact URL. If the public API origin is wrong, check AUTH_BASE_URL.
      </p>
    </div>
  )
}

export function ProviderSetup({ provider }: { provider: Models.Provider }) {
  const session = useSession()
  // The optimistic cookie may describe a previous role. Wait for /v1/me.
  const role =
    session.isSuccess && session.fetchStatus === 'idle' ? session.data?.user.role : undefined
  if (!canShowSetup(provider.slug, role)) {
    const sentence = provider.oauth?.configured
      ? 'Sign in to give Cloudrive access to your Google Drive.'
      : 'Google Drive sign-in is currently unavailable.'
    return (
      <p role="status" className="text-sm">
        {sentence}
      </p>
    )
  }
  const guide = providerGuide(provider.slug)
  if (!guide) return null
  const oauth = provider.auth_type === 'oauth2'
  const setup = provider.oauth
  const oauthSentence = !setup
    ? 'Server configuration is unavailable. Ask your administrator to check the API.'
    : setup.configured
      ? `Continue with ${provider.name} to sign in and grant access. Cloudrive stores encrypted tokens and needs a refresh token to stay connected.`
      : `${provider.name} OAuth is not configured on this server. Ask your administrator to complete setup and restart the API, then reload this page.`
  return (
    <section className="space-y-3 text-sm [overflow-wrap:anywhere]">
      {oauth && <p role="status">{oauthSentence}</p>}
      <details className="rounded-lg border bg-muted/30 p-3" open={!setup?.configured}>
        <summary className="cursor-pointer font-medium">
          {provider.name} {oauth ? 'server setup' : 'setup'}
        </summary>
        <div className="mt-3 space-y-3">
          {guide.consoleLink && (
            <a
              className="inline-flex items-center gap-1 text-primary underline underline-offset-4"
              href={guide.consoleLink[1]}
              target="_blank"
              rel="noopener noreferrer"
            >
              {guide.consoleLink[0]} <IconExternalLink className="size-4" />
            </a>
          )}
          <ol className="list-decimal space-y-2 pl-5">
            {guide.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {setup?.redirect_uri && <RedirectURL url={setup.redirect_uri} />}
          <p className="text-muted-foreground">{guide.troubleshooting}</p>
        </div>
      </details>
    </section>
  )
}
