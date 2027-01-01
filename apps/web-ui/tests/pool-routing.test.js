import { expect, test } from 'bun:test'

import { PoolRoutingSchema, routingBody, routingForm } from '../src/lib/api/dtos/pool-routing'

const members = ['a', 'b', 'c'].map((account_id) => ({ account_id }))
const saved = (more) => ({
  members,
  upload_routing: {
    strategy: 'most_free',
    account_ids: [],
    min_size_bytes: 0,
    file_types: [],
    ...more,
  },
})

test('routing keeps the saved order, drops former members and appends new ones', () => {
  const form = routingForm(saved({ strategy: 'priority', account_ids: ['c', 'gone', 'a'] }))
  expect(form.order).toEqual(['c', 'a', 'b'])
  expect(routingBody(form)).toEqual({
    strategy: 'priority',
    account_ids: ['c', 'a', 'b'],
    min_size_bytes: 0,
    file_types: [],
  })
})

test('a size or type rule round-trips and needs an account and a condition', () => {
  const rule = {
    strategy: 'size_route',
    account_ids: ['b'],
    min_size_bytes: 500 * 1024 * 1024,
    file_types: ['mp4', 'image/*'],
  }
  const form = routingForm(saved(rule))
  expect(routingBody(form)).toEqual(rule)
  const valid = (change) => PoolRoutingSchema.safeParse({ ...form, ...change }).success
  expect(valid({})).toBe(true)
  expect(valid({ min_size_mb: '' })).toBe(true)
  expect(valid({ target: '' })).toBe(false)
  expect(valid({ min_size_mb: '', file_types: ' , ' })).toBe(false)
  expect(valid({ min_size_mb: '1.5' })).toBe(false)
  expect(valid({ strategy: 'most_free', target: '', min_size_mb: '', file_types: '' })).toBe(true)
})
