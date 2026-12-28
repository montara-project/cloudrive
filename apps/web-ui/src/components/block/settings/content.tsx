import { Tabs, TabsContent } from '@cloudrive/shared/ui'
import { useQueryStates, parseAsString } from 'nuqs'

import OrganizationContent from '../organizations/content'
import S3Content from '../s3/content'
import WorkspaceContent from '../workspaces/content'
import AppearanceContent from './appearance-content'
import GeneralContent from './general-content'
import HelpContent from './help-content'
import NotificationsContent from './notifications-content'
import OrganizationsBoard from './organizations-board'
import PrivacyContent from './privacy-content'
import ProfileContent from './profile-content'
import S3GatewayContent from './s3-content'
import SecurityContent from './security-content'
import SharingContent from './sharing-content'
import StorageSettingsPanel from './storage-panel'
import SyncContent from './sync-content'
import WorkspacesBoard from './workspaces-board'

const DEFAULT_TAB = 'profile'
const IMPLEMENTED_TABS: Record<string, true> = {
  profile: true,
  security: true,
  notifications: true,
  general: true,
  appearance: true,
  storage: true,
  sync: true,
  s3: true,
  organizations: true,
  workspaces: true,
  sharing: true,
  privacy: true,
  help: true,
}

/**
 * Settings shell. Navigation now lives in the swapped settings sidebar
 * (SettingsSidebar, driven by the same `?tab=` param), so the content area
 * renders only the active panel — no in-page tab strip. `account` is kept as
 * an alias of `profile` for links minted before the redesign (user menu,
 * old bookmarks). `?view=` is each panel's own sub-tab, cleared on switch.
 */
export default function SettingContent() {
  const [{ tab, view }, setParams] = useQueryStates({ tab: parseAsString, view: parseAsString })

  const requested = tab === 'account' ? DEFAULT_TAB : (tab ?? DEFAULT_TAB)
  const active = IMPLEMENTED_TABS[requested] ? requested : DEFAULT_TAB

  return (
    <Tabs
      // The dashboard container owns page width and padding. Reset only the panel wrappers.
      className="min-w-0 [&>[role=tabpanel]>*]:max-w-none [&>[role=tabpanel]>*]:py-0"
      value={active}
      onValueChange={(value) =>
        setParams({ tab: value === DEFAULT_TAB ? null : value, view: null })
      }
    >
      <TabsContent value="profile" className="mt-0">
        <ProfileContent />
      </TabsContent>
      <TabsContent value="security" className="mt-0">
        <SecurityContent />
      </TabsContent>
      <TabsContent value="notifications" className="mt-0">
        <NotificationsContent />
      </TabsContent>
      <TabsContent value="general" className="mt-0">
        <GeneralContent />
      </TabsContent>
      <TabsContent value="appearance" className="mt-0">
        <AppearanceContent />
      </TabsContent>
      <TabsContent value="storage" className="mt-0">
        <StorageSettingsPanel />
      </TabsContent>
      <TabsContent value="sync" className="mt-0 min-w-0">
        <SyncContent />
      </TabsContent>
      <TabsContent value="s3" className="mt-0">
        {view === 'buckets' ? <S3Content /> : <S3GatewayContent />}
      </TabsContent>
      <TabsContent value="organizations" className="mt-0">
        {view === 'list' ? <OrganizationContent /> : <OrganizationsBoard />}
      </TabsContent>
      <TabsContent value="workspaces" className="mt-0">
        {view === 'list' ? <WorkspaceContent /> : <WorkspacesBoard />}
      </TabsContent>
      <TabsContent value="sharing" className="mt-0">
        <SharingContent />
      </TabsContent>
      <TabsContent value="privacy" className="mt-0">
        <PrivacyContent />
      </TabsContent>
      <TabsContent value="help" className="mt-0">
        <HelpContent />
      </TabsContent>
    </Tabs>
  )
}
