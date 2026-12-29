import { expect, test } from 'bun:test'

import {
  notificationPayload,
  preferenceSummary,
  resolvePrefs,
} from '../src/components/block/settings/notifications-parts'

test('the default selection has three topics and a weekly email frequency', () => {
  const saved = resolvePrefs()
  expect(saved.digest).toBe('weekly')
  expect(preferenceSummary(saved, saved)).toEqual({
    changed: [],
    selected: '3 of 5 topics selected',
  })
  expect(resolvePrefs({ file_shared: false }).file_shared).toBe(false)
})

test('a digest change counts as an edit but never as a selected topic', () => {
  const saved = resolvePrefs()
  const edited = { ...saved, product_news: true, digest: 'daily' }
  expect(preferenceSummary(edited, saved)).toEqual({
    changed: ['Product news', 'Email frequency'],
    selected: '4 of 5 topics selected',
  })
  expect(preferenceSummary(edited, edited).changed).toEqual([])
  const none = {
    ...saved,
    file_shared: false,
    link_opened: false,
    storage_alert: false,
    digest: 'immediately',
  }
  expect(preferenceSummary(none, saved).selected).toBe('0 of 5 topics selected')
  expect(preferenceSummary({ ...none, weekly_digest: true }, none).changed).toEqual([
    'Weekly summary',
  ])
})

test('the request preserves editable profile values without copying identity or other settings', () => {
  const user = {
    first_name: 'Sari Ayu',
    last_name: 'Utami',
    bio: 'First line\nSecond line',
    phone: '+62 800',
    email: 'user@example.com',
    privacy_prefs: { show_profile: false },
  }
  const prefs = resolvePrefs({ weekly_digest: true, digest: 'daily' })
  expect(notificationPayload(user, prefs)).toEqual({
    first_name: user.first_name,
    last_name: user.last_name,
    job_title: '',
    bio: user.bio,
    phone: user.phone,
    notification_prefs: prefs,
  })
})
