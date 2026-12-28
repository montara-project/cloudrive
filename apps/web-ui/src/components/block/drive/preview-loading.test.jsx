import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { PDFPageLoading, PreviewLoading } from './preview-loading'

test('preview placeholders expose one status without fabricated progress', () => {
  for (const [node, label] of [
    [<PreviewLoading key="image" kind="image" />, 'Loading image…'],
    [<PreviewLoading key="pdf" kind="pdf" />, 'Loading page 1…'],
    [<PDFPageLoading key="page" page={7} />, 'Loading page 7…'],
    [<PreviewLoading key="generic" />, 'Loading preview…'],
  ]) {
    const html = renderToStaticMarkup(node)
    expect(html.match(/role="status"/g)).toHaveLength(1)
    expect(html).toContain(label)
    expect(html).not.toMatch(/progressbar|aria-valuenow/)
  }
})

test('PDF toolbar reserves disabled controls before document metadata arrives', () => {
  const html = renderToStaticMarkup(<PreviewLoading kind="pdf" />)
  expect(html.match(/<button[^>]*disabled/g)).toHaveLength(4)
  expect(html).toContain('Page 1/…')
})
