import { expect, test } from 'bun:test'

import { SETTINGS_MENU, settingsCrumbs, settingsPathForTab } from '../src/data/settings-menu'

test('every settings page has its own breadcrumb', () => {
  for (const { label, items } of SETTINGS_MENU)
    for (const item of items) {
      const crumbs = settingsCrumbs(item.to)
      expect(crumbs[0]).toBe('Settings')
      expect(crumbs).toContain(label)
      expect(crumbs.at(-1)).toBe(item.label)
    }
  expect(settingsCrumbs('/settings/general/')).toEqual(['Settings', 'General'])
  expect(settingsCrumbs('/dashboard')).toBeUndefined()
})

test('old ?tab= links resolve to a page', () => {
  expect(settingsPathForTab('s3')).toBe('/settings/s3')
  expect(settingsPathForTab('security')).toBe('/settings/account/security')
  for (const tab of ['account', 'nope', '', undefined, null])
    expect(settingsPathForTab(tab)).toBe('/settings/account/profile')
})
