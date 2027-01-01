import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { toast } from 'sonner'

import {
  uploadPath,
  folderResolver,
  droppedFiles,
} from '../src/components/block/drive/folder-upload'
import { uploadSelection } from '../src/components/block/drive/upload-selection'

let dismiss
beforeEach(() => {
  dismiss = spyOn(toast, 'dismiss').mockImplementation(() => {})
})
afterEach(() => dismiss.mockRestore())

function file(path) {
  const item = new File(['x'], path.split('/').at(-1))
  Object.defineProperty(item, 'webkitRelativePath', { value: path })
  return item
}

test('relative paths preserve exact names and keep plain files at the selected destination', async () => {
  expect(uploadPath(new File([], 'photo.jpg'))).toBe('')
  expect(uploadPath(file('My photos/年/.hidden'))).toBe('My photos/年')
  const sent = []
  await uploadSelection(
    [file('a/x.txt'), file('b/x.txt'), file('a/y.txt')],
    'docs/',
    (batch, key) => sent.push([key, batch.length])
  )
  expect(sent).toEqual([
    ['docs/a/', 2],
    ['docs/b/', 1],
  ])
})

test('invalid path components and mismatched names cannot change the destination', () => {
  for (const path of [
    '../a',
    'a/../b',
    './a',
    'a/./b',
    '/a',
    '//server/x',
    'C:/x',
    'C:\\x',
    'a\\b/x',
    'x//a',
    'x/ /a',
    'x/',
    'a\u0000/x',
    'a\n/x',
    'a\u007f/x',
    'a\u009f/x',
  ]) {
    expect(() => uploadPath(file(path))).toThrow()
  }
  expect(() => uploadPath({ name: 'other', webkitRelativePath: 'folder/name' })).toThrow()
})

test('200 simultaneous requests share every parent promise and retain resolved IDs', async () => {
  const calls = []
  const resolve = folderResolver(
    'root',
    async (parent, name) => {
      calls.push([parent, name])
      return parent + '-' + name
    },
    new AbortController().signal
  )
  const results = await Promise.all(Array.from({ length: 200 }, () => resolve('a/b/c')))
  expect(new Set(results)).toEqual(new Set(['root-a-b-c']))
  expect(await resolve('a/z/c')).toBe('root-a-z-c')
  expect(calls).toEqual([
    ['root', 'a'],
    ['root-a', 'b'],
    ['root-a-b', 'c'],
    ['root-a', 'z'],
    ['root-a-z', 'c'],
  ])
})

test('failed parents are attempted once and independent branches still resolve', async () => {
  const calls = []
  const resolve = folderResolver(
    'root',
    async (parent, name) => {
      calls.push(name)
      if (name === 'bad') throw new Error('denied')
      return parent + '/' + name
    },
    new AbortController().signal
  )
  const result = await Promise.allSettled(['bad/a', 'bad/b', 'good/c'].map(resolve))
  expect(result.map((r) => r.status)).toEqual(['rejected', 'rejected', 'fulfilled'])
  expect(result[2].value).toEqual('root/good/c')
  expect(calls).toEqual(['bad', 'good', 'c'])
})

test('cancel during creation stops descendants even if the provider completes', async () => {
  const controller = new AbortController()
  const calls = []
  const resolve = folderResolver(
    'root',
    async (_, name, signal) => {
      expect(signal).toBe(controller.signal)
      calls.push(name)
      controller.abort()
      return 'id'
    },
    controller.signal
  )
  await expect(resolve('a/b/c')).rejects.toThrow()
  expect(calls).toEqual(['a'])
})

const leaf = (name) => ({
  name,
  isFile: true,
  isDirectory: false,
  file: (done) => done(new File([], name)),
})
const dir = (name, ...pages) => ({
  name,
  isDirectory: true,
  createReader: () => ({ readEntries: (done) => done(pages.shift() ?? []) }),
})
const item = (entry) => ({ kind: 'file', webkitGetAsEntry: () => entry })

test('drop drains every page, traverses nested directories and keeps loose files', async () => {
  const root = dir('root', [dir('nested', [leaf('a')])], [leaf('b')])
  const files = await droppedFiles({ items: [item(root), item(leaf('loose'))] })
  expect(files.map((f) => [uploadPath(f), f.name])).toEqual([
    ['root/nested', 'a'],
    ['root', 'b'],
    ['', 'loose'],
  ])
  expect(await droppedFiles({ files, items: [] })).toEqual(files)
  await expect(
    droppedFiles({ items: [item(dir('root', [dir('..', [leaf('x')])]))] })
  ).rejects.toThrow()
})

test('queue receives only resolved destinations and refreshes once after partial failure', async () => {
  const sent = []
  let refreshed = 0
  await uploadSelection(
    [file('x/photo.jpg'), file('x/bad/no.txt'), file('x/good/ok.txt')],
    'root',
    (batch, id) => sent.push([batch[0].name, id]),
    async (parent, name) => {
      if (name === 'bad') throw new Error('denied')
      return parent + '-' + name
    },
    () => refreshed++
  )
  expect(sent).toEqual([
    ['photo.jpg', 'root-x'],
    ['ok.txt', 'root-x-good'],
  ])
  expect(refreshed).toBe(1)
})

test('canceling a batch also withholds already prepared files', async () => {
  const controller = new AbortController()
  const sent = []
  await uploadSelection(
    [file('one/a'), file('one/two/b')],
    'root',
    (batch) => sent.push(...batch),
    async (_, name) => {
      if (name === 'two') controller.abort()
      return name
    },
    undefined,
    controller.signal
  )
  expect(sent).toHaveLength(0)
})
