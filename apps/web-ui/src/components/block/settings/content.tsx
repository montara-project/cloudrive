import { SectionCardPanel } from '@cloudrive/shared/block'
import { Avatar, AvatarFallback, AvatarImage } from '@cloudrive/shared/ui'
import { Button } from '@cloudrive/shared/ui'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@cloudrive/shared/ui'
import { IconUser } from '@tabler/icons-react'
import { useQueryStates, parseAsString } from 'nuqs'

import PageHeader from '@/components/layout/page-header'
import { useSession, useSignOut } from '@/hooks/use-session'

import OrganizationContent from '../organizations/content'
import S3Content from '../s3/content'
import WorkspaceContent from '../workspaces/content'
import StorageSettingsPanel from './storage-panel'

export default function SettingContent() {
  // Tab lives in `?tab=` so links can deep-link a panel; the default stays
  // out of the URL to keep it clean. `?view=` is each panel's own sub-tab
  // (storage: overview/providers, s3: buckets), so switching panels clears it.
  const [{ tab }, setParams] = useQueryStates({ tab: parseAsString, view: parseAsString })

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Settings"
        description="Storage, the S3 gateway, your account, organizations and workspaces."
      />
      <Tabs
        value={tab ?? 'storage'}
        onValueChange={(value) =>
          setParams({ tab: value === 'storage' ? null : value, view: null })
        }
        className="flex flex-col gap-4"
      >
        <TabsList className="w-fit">
          <TabsTrigger value="storage">Storage</TabsTrigger>
          <TabsTrigger value="s3">S3 Gateway</TabsTrigger>
          <TabsTrigger value="account">Account</TabsTrigger>
          <TabsTrigger value="organizations">Organizations</TabsTrigger>
          <TabsTrigger value="workspaces">Workspaces</TabsTrigger>
        </TabsList>

        <TabsContent value="storage" className="mt-0">
          <StorageSettingsPanel />
        </TabsContent>
        <TabsContent value="s3" className="mt-0">
          <S3Content />
        </TabsContent>
        <TabsContent value="account">
          <AccountCard />
        </TabsContent>
        <TabsContent value="organizations" className="mt-0">
          <OrganizationContent />
        </TabsContent>
        <TabsContent value="workspaces" className="mt-0">
          <WorkspaceContent />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function AccountCard() {
  const { data: session, isLoading } = useSession()
  const { signOut, isSigningOut } = useSignOut()

  const user = session?.user

  return (
    <SectionCardPanel icon={IconUser} title="Account" description="Your account and session.">
      <div className="p-4">
        {isLoading ? (
          <div className="py-10 text-center">
            <span className="inline-block size-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : !user ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Could not load your profile.
          </p>
        ) : (
          <div className="flex flex-col gap-6">
            <div className="flex items-center gap-4">
              <Avatar className="size-14 rounded-lg">
                <AvatarImage src={user.image} alt={user.first_name} />
                <AvatarFallback className="rounded-lg text-lg">
                  {(user.first_name?.[0] ?? user.email[0] ?? 'U').toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div>
                <p className="text-lg font-medium">
                  {[user.first_name, user.last_name].filter(Boolean).join(' ') || user.email}
                </p>
                <p className="text-sm text-muted-foreground">{user.email}</p>
              </div>
            </div>

            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">User ID</dt>
                <dd className="font-mono text-xs">{user.id}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Member since</dt>
                <dd>{user.created_at ? new Date(user.created_at).toLocaleDateString() : '—'}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Sign-in method</dt>
                <dd className="capitalize">{session?.data.provider ?? '—'}</dd>
              </div>
            </dl>

            <div className="border-t border-border pt-4">
              <Button variant="destructive" size="sm" disabled={isSigningOut} onClick={signOut}>
                {isSigningOut ? 'Signing out…' : 'Sign out'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </SectionCardPanel>
  )
}
