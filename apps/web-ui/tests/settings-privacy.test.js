import { expect, test } from 'bun:test'

import {
  resolvePrivacyPrefs,
  privacyChanges,
  privacyPayload,
} from '../src/components/block/settings/privacy-parts'

test('partial privacy settings keep explicit false values and use API defaults', () => {
  expect(resolvePrivacyPrefs({ appear_in_search: false })).toEqual({
    show_profile: true,
    appear_in_search: false,
    share_activity: false,
    name_on_links: true,
  })
})
test('privacy changes match the edited switches and clear on reset', () => {
  const saved = resolvePrivacyPrefs()
  const changed = { ...saved, appear_in_search: false, name_on_links: false }
  expect(privacyChanges(changed, saved)).toEqual(['Member search', 'Name on public links'])
  expect(privacyChanges(saved, saved)).toEqual([])
})
test('privacy update keeps editable profile fields and leaves other preferences untouched', () => {
  const profile = {
    first_name: 'Sari',
    last_name: 'Utami',
    phone: '123',
    bio: 'Studio',
    job_title: 'Lead',
  }
  const prefs = resolvePrivacyPrefs({ show_profile: false })
  expect(privacyPayload({ ...profile, notification_prefs: {} }, prefs)).toEqual({
    ...profile,
    privacy_prefs: prefs,
  })
})
