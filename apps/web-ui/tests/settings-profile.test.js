import { expect, test } from 'bun:test'

import {
  changedFields,
  profileDraft,
  profilePayload,
} from '../src/components/block/settings/profile-model'

const user = { first_name: 'Sari Ayu', last_name: 'Utami' }
const initial = profileDraft(user)

test('a first profile starts clean and edits count once per visible field', () => {
  expect(changedFields({ ...initial, phone: ' ' }, initial)).toEqual([])
  const edited = { ...initial, job_title: ' Lead ', bio: ' Photo\nVideo ' }
  expect(changedFields(edited, initial)).toEqual(['Job title', 'Bio'])
  expect(profilePayload(edited, user)).toEqual({
    ...user,
    job_title: 'Lead',
    bio: 'Photo\nVideo',
    phone: '',
  })
})

test('editing a full name supports single and multiple names and clears optional fields', () => {
  const previous = { ...user, phone: '123' }
  expect(profilePayload({ ...initial, name: ' Dwi  ' }, previous)).toMatchObject({
    first_name: 'Dwi',
    last_name: '',
    phone: '',
  })
  expect(profilePayload({ ...initial, name: ' Dwi  Budi Angga ' }, previous)).toMatchObject({
    first_name: 'Dwi',
    last_name: 'Budi Angga',
  })
  expect(changedFields({ ...initial, name: 'Dwi Budi Angga' }, initial)).toEqual(['Full name'])
})
