import { test, expect } from 'bun:test'

import {
  resolveGeneralPrefs,
  changedPreferences,
  formatSpecimenTime,
  formatSpecimenDate,
  SPECIMEN_DATE,
  destinationOptions,
} from './general-parts'
test('edited preferences report exactly the changed fields and preserve false after save', () => {
  const saved = resolveGeneralPrefs()
  const edited = { ...saved, language: 'id', date_format: 'iso', auto_rename: false }
  expect(changedPreferences(edited, saved)).toEqual([
    'Language',
    'Date format',
    'Duplicate handling',
  ])
  expect(changedPreferences(edited, resolveGeneralPrefs(edited))).toEqual([])
})
test('preview time and date follow the same instant across midnight', () => {
  expect(formatSpecimenTime(SPECIMEN_DATE, 'Asia/Jakarta')).toBe('09:12')
  expect(formatSpecimenDate(SPECIMEN_DATE, 'iso', 'America/Los_Angeles')).toBe('2026-12-10')
})
test('current inbox and saved workspace resolve separately', () => {
  const workspace = { slug: 'production', id: 'w1', name: 'Production' }
  const other = { slug: 'design', id: 'w2', name: 'Design' }
  const options = destinationOptions([workspace, other], workspace, 'w2')
  expect(options).toEqual([
    { value: '', label: 'Production / Inbox' },
    { value: 'w2', label: 'Design / Inbox' },
  ])
  expect(destinationOptions([workspace], workspace, 'production')).toEqual([
    { value: 'production', label: 'Production / Inbox' },
  ])
  expect(destinationOptions([], undefined, 'legacy').at(-1).value).toBe('legacy')
})
