import { BlobWriter, ZipWriter, TextReader } from '@zip.js/zip.js'
import { expect, test } from 'bun:test'
import { lexer } from 'marked'
import { renderToStaticMarkup } from 'react-dom/server'

import { archiveXml, readArchive } from '../src/components/block/drive/preview-archive'
import {
  format,
  formatClock,
  mediaAllowed,
  step,
} from '../src/components/block/drive/preview-format'
import { markdown, source, tableRows } from '../src/components/block/drive/preview-text'

for (const [kind, extensions] of Object.entries({
  image: 'apng jpe jfif cur png jpg jpeg gif webp avif bmp ico svg',
  pdf: 'pdf',
  audio: 'wave weba m4b mp3 wav ogg m4a flac',
  video: 'mp4 webm mov',
  text: 'ipynb geojson ndjson dockerfile gitignore dart scala mjs tar tgz gz bz2 html ts tsx json yaml yml csv tsv md txt',
  archive: 'epub jar apk cbz docm xlsm pptm docx xlsx pptx zip odt ods odp odg',
  fallback: 'exe doc xls',
})) {
  test('selects ' + kind + ' from extension independently of claimed MIME', () => {
    for (const ext of extensions.split(' '))
      expect(format({ name: 'a.' + ext.toUpperCase(), content_type: 'text/html' }).kind).toBe(kind)
  })
}
test('Google documents use PDF export and unsupported native files cannot be downloaded', () => {
  for (const type of ['document', 'spreadsheet', 'presentation', 'drawing', 'form']) {
    const info = format({
      name: 'report.mp4',
      provider_slug: 'google_drive',
      content_type: 'application/vnd.google-apps.' + type,
    })
    expect(info.kind).toBe(type === 'form' ? 'fallback' : 'pdf')
    expect(!!info.download).toBe(type !== 'form')
  }
})
test('source and Markdown never emit user markup or active links', () => {
  const attack =
    '<script>alert(1)</script>\n\n<svg onload="alert(1)"/>\n\n[x](javascript:alert(1))\n\n**ok** [link](https://example.com)'
  for (const html of [
    renderToStaticMarkup(source(attack)),
    renderToStaticMarkup(markdown(lexer(attack))),
  ]) {
    expect(html).not.toMatch(/<script|<svg|href="javascript:/)
  }
  expect(renderToStaticMarkup(markdown(lexer(attack)))).toContain('rel="noopener noreferrer"')
})
test('delimited data respects embedded delimiters, quotes and newlines', () => {
  expect(tableRows('a,"b,c"\r\n"one\ntwo","a""b"', ',')).toEqual([
    ['a', 'b,c'],
    ['one\ntwo', 'a"b'],
  ])
  expect(tableRows('a\tb', '\t')).toEqual([['a', 'b']])
})
test('navigation preserves normal player and input shortcuts', () => {
  expect(step('ArrowLeft', 'BUTTON')).toBe(-1)
  expect(step('ArrowRight', 'DIV')).toBe(1)
  for (const el of ['VIDEO', 'AUDIO', 'INPUT']) expect(step('ArrowRight', el)).toBe(0)
  for (const el of ['BUTTON', 'DIV']) expect(step('ArrowRight', el, true)).toBe(0)
})
test('clock floors, pads and guards non-finite durations', () => {
  expect(formatClock(0)).toBe('0:00')
  expect(formatClock(75.9)).toBe('1:15')
  expect(formatClock(3725)).toBe('1:02:05')
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -5])
    expect(formatClock(bad)).toBe('0:00')
})
test('media grants reject another user, another file, logout and expiration', () => {
  const grant = { user: 'u', url: 'a', until: 123 }
  expect(mediaAllowed(grant, 'a', 'u', 122)).toBe(true)
  for (const [url, user, now] of [
    ['a', 'v', 120],
    ['a', undefined, 120],
    ['b', 'u', 120],
    ['a', 'u', 123],
  ])
    expect(mediaAllowed(grant, url, user, now)).toBe(false)
})
test('zip lists entries without running content and Office requires expected parts', async () => {
  const zip = new ZipWriter(new BlobWriter(), { useWebWorkers: false })
  await zip.add('report.html', new TextReader('<script>'), { level: 0 })
  const blob = await zip.close()
  const signal = new AbortController().signal
  expect((await readArchive(blob, 'zip', signal))[0].rows).toEqual([['report.html', '8 B']])
  await expect(readArchive(blob, 'docx', signal)).rejects.toThrow()
})

test('notebooks show only source and saved text, with escaped HTML and no active output', async () => {
  const { notebook } = await import('../src/components/block/drive/preview-notebook')
  const doc = {
    nbformat: 4,
    cells: [
      { cell_type: 'markdown', source: ['# Header', '\n<img src="https://example.invalid">'] },
      {
        cell_type: 'code',
        source: 'print(42)',
        outputs: [
          { text: ['42\n'] },
          { data: { 'text/plain': 'saved', 'text/html': 'unsafe' } },
          { data: { 'application/javascript': 'unsafe' } },
          { traceback: ['ExampleError'] },
        ],
      },
    ],
  }
  const html = renderToStaticMarkup(notebook(JSON.stringify(doc)))
  expect(html).toContain('print(42)')
  expect(html).toContain('42\n')
  expect(html).toContain('saved')
  expect(html).toContain('ExampleError')
  expect(html).not.toMatch(/<img|unsafe/)
  for (const bad of ['{}', 'null', '{"nbformat":4,"cells":[{"cell_type":"code","source":[1]}]}'])
    expect(() => notebook(bad)).toThrow()
})

test('zip-based packages list contents and reject malformed ebook and Office parts', async () => {
  const writer = new ZipWriter(new BlobWriter(), { useWebWorkers: false })
  await writer.add('script.js', new TextReader('throw Error()'), { level: 0 })
  const blob = await writer.close()
  const signal = new AbortController().signal
  for (const ext of ['jar', 'apk', 'cbz', 'whl'])
    expect((await readArchive(blob, ext, signal))[0].rows[0][0]).toBe('script.js')
  for (const ext of ['epub', 'docm', 'xlsm', 'pptm'])
    await expect(readArchive(blob, ext, signal)).rejects.toThrow()
})

test('EPUB strips inert HTML doctypes and rejects DTDs with entities or subsets', () => {
  const declaration = `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN"
    'http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd'>`
  for (const header of ['<!DOCTYPE html>', declaration])
    expect(archiveXml(header + '<html/>', 'epub')).toBe('<html/>')
  expect(() => archiveXml(declaration, 'docx')).toThrow()
  for (const header of [
    '<!DOCTYPE html SYSTEM "external">',
    '<!ENTITY x SYSTEM "external">',
    declaration.slice(0, -1) + ' []>',
    declaration.slice(0, -1) + ' [<!ENTITY x "value">]>',
    declaration + declaration,
  ])
    expect(() => archiveXml(header, 'epub')).toThrow()
})
