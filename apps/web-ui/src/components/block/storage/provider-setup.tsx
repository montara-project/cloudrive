import {
  Button,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@cloudrive/shared/ui'
import { IconCopy, IconExternalLink } from '@tabler/icons-react'
import { Info } from 'lucide-react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { AccountIdentity } from '@/components/layout/account-identity'
import { useSession } from '@/hooks/use-session'

import { canShowSetup, providerGuide } from './provider-guides'
import { s3Guides } from './s3-guides'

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

const infoBoxStyle =
  'flex items-start gap-3 rounded-[11px] bg-[#F0F6FF] px-4 py-[15px] text-[14.5px] font-semibold leading-[22px] text-[#365673] dark:bg-primary/10 dark:text-primary'

export function ProviderSetup({
  provider,
  brand = 'other',
  onBrand,
  infoBox = false,
}: {
  provider: Models.Provider
  brand?: string
  onBrand?: (brand: string) => void
  infoBox?: boolean
}) {
  const session = useSession()
  // The optimistic cookie may describe a previous role. Wait for /v1/me.
  const role =
    session.isSuccess && !session.isPlaceholderData && session.fetchStatus === 'idle'
      ? session.data?.user.role
      : undefined
  if (!canShowSetup(provider.slug, role)) {
    const sentence = provider.oauth?.configured
      ? 'Sign in to give Cloudrive access to your Google Drive.'
      : 'Google Drive sign-in is currently unavailable.'
    return infoBox ? (
      <p role="status" className={infoBoxStyle}>
        <Info className="mt-0.5 size-[17px] shrink-0 text-[#0078D4] dark:text-primary" />
        {sentence}
      </p>
    ) : (
      <p role="status" className="text-sm">
        {sentence}
      </p>
    )
  }
  const guide = providerGuide(provider.slug, brand)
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
      {oauth &&
        (infoBox ? (
          <p role="status" className={infoBoxStyle}>
            <Info className="mt-0.5 size-[17px] shrink-0 text-[#0078D4] dark:text-primary" />
            {oauthSentence}
          </p>
        ) : (
          <p role="status">{oauthSentence}</p>
        ))}
      <details className="rounded-lg border bg-muted/30 p-3" open={!setup?.configured}>
        <summary className="cursor-pointer font-medium">
          {provider.name} {oauth ? 'server setup' : 'setup'}
        </summary>
        <div className="mt-3 space-y-3">
          {guide.example && (
            <div className="space-y-1">
              <label htmlFor="s3-brand" className="font-medium">
                S3 service
              </label>
              <Select value={brand} onValueChange={onBrand}>
                <SelectTrigger
                  id="s3-brand"
                  className="w-full min-w-0 h-auto gap-[4px] px-[8px] text-left text-sm whitespace-normal [&>span]:min-w-0 [&>span]:line-clamp-none py-1"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" className="max-w-[calc(100vw-1rem)]">
                  {Array.from(s3Guides, ([id, service]) => (
                    <SelectItem key={id} value={id} textValue={service.name}>
                      <AccountIdentity wrap name={service.name} slug="s3_compatible" brand={id} />
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Replace every REPLACE_ value with your own, including the region. Brand changes
                preserve edited fields.
              </p>
            </div>
          )}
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
          {guide.example && (
            <div className="space-y-1 rounded-md bg-background p-3">
              <p className="font-medium">Example only</p>
              <p>
                Credentials · endpoint <code className="select-all">{guide.example.endpoint}</code>
              </p>
              <p>
                Settings · region <code className="select-all">{guide.example.region}</code>
              </p>
            </div>
          )}
          {setup?.redirect_uri && <RedirectURL url={setup.redirect_uri} />}
          <p className="text-muted-foreground">{guide.troubleshooting}</p>
        </div>
      </details>
    </section>
  )
}
