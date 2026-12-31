import { expect, test } from 'bun:test'

import { nextSlug } from '../src/components/block/common/name-slug'

test('generated slugs track name changes until the user customizes them', () => {
  expect(nextSlug('', '', 'Acme Studio!')).toBe('acme-studio')
  expect(nextSlug('Acme Studio!', 'acme-studio', 'New Team')).toBe('new-team')
  expect(nextSlug('New Team', 'new-team', '')).toBe('')
  expect(nextSlug('New Team', 'custom', 'Renamed')).toBe('custom')
})
