import { expect, mock, test } from 'bun:test'

mock.module('./manager-http', () => ({ managerHttp: { page: (_ws, _path, params) => params } }))
const { managerCleanup } = await import('./manager-cleanup')

test('live cleanup lists respect the smaller server limit on every page', () => {
  for (const category of ['empty', 'shortcut', 'large']) {
    const params = managerCleanup.items('ws', category, {}, 'next')
    expect(params).toEqual({ category, cursor: 'next', limit: category === 'large' ? 50 : 25 })
  }
})
