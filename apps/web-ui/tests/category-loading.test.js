import { expect, test } from 'bun:test'

import { categoryStep } from '../src/components/block/drive/category-step'

test('category pagination fills short pages, with a hard stop even on empty cursors', () => {
  expect(categoryStep({}, 1, 0, true, 0)).toBe('next')
  expect(categoryStep({}, 2, 12, true, 1)).toBe('next')
  expect(categoryStep({}, 3, 0, true, 2)).toBeUndefined()
  expect(categoryStep({}, 1, 0, true, 2)).toBeUndefined()
  expect(categoryStep({}, 1, 24, true, 0)).toBeUndefined()
  expect(categoryStep({}, 1, 0, false, 0)).toBeUndefined()
})
