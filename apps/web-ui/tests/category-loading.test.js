import { expect, test } from 'bun:test'

import { categoryStep } from '../src/components/block/drive/category-step'

test('category pagination fills short pages, with a hard stop even on empty cursors', () => {
  expect(categoryStep({}, 1, 0, true, 0, 0)).toBe('next')
  expect(categoryStep({}, 2, 12, true, 1, 0)).toBe('next')
  expect(categoryStep({}, 3, 0, true, 2, 0)).toBeUndefined()
  expect(categoryStep({}, 1, 0, true, 2, 0)).toBeUndefined()
  expect(categoryStep({}, 1, 24, true, 0, 0)).toBeUndefined()
  expect(categoryStep({}, 1, 0, false, 0, 0)).toBeUndefined()
})

test('index polling backs off, stops on completion, retry or budget exhaustion', () => {
  const indexing = { indexing: true }
  const step = (polls) => categoryStep(indexing, 1, 0, false, 0, polls)
  expect([0, 1, 2, 3, 4, 5].map(step)).toEqual([3000, 6000, 12000, 24000, 48000, undefined])
  expect(categoryStep({ indexing: false }, 1, 0, false, 0, 1)).toBeUndefined()
  expect(categoryStep({ ...indexing, retryable: true }, 1, 0, true, 0, 0)).toBeUndefined()
  expect(categoryStep(indexing, 4, 60, true, 0, 0)).toBeUndefined()
})
