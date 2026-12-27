import { BlobWriter, ZipWriter, TextReader } from '@zip.js/zip.js'
import { expect, test } from 'bun:test'
import { lexer } from 'marked'
import { renderToStaticMarkup } from 'react-dom/server'

import { readArchive } from '../src/components/block/drive/preview-archive'
import { format, mediaAllowed, step } from '../src/components/block/drive/preview-format'
import { markdown, source, tableRows } from '../src/components/block/drive/preview-text'

for (const [kind, extensions] of Object.entries({
  image: 'png jpg jpeg gif webp avif bmp ico svg',
  pdf: 'pdf',
  audio: 'mp3 wav ogg m4a flac',
  video: 'mp4 webm mov',
  text: 'html ts tsx json yaml yml csv tsv md txt',
  archive: 'docx xlsx pptx zip odt ods odp odg',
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
