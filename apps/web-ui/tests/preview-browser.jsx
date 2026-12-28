import { createRoot } from 'react-dom/client'

import { readArchive } from '../src/components/block/drive/preview-archive'
import { mediaAllowed, step } from '../src/components/block/drive/preview-format'
import PDF from '../src/components/block/drive/preview-pdf'

const root = createRoot(document.querySelector('#root'))
async function check(file) {
  const ext = file.name.split('.').pop()
  if (ext === 'pdf') {
    let failed = false
    root.render(<PDF blob={file} fail={() => (failed = true)} />)
    for (let i = 0; i < 100 && !failed; i++) {
      await new Promise((r) => setTimeout(r, 100))
      const canvas = document.querySelector('canvas')
      if (
        canvas &&
        !document.querySelector('[role=status]') &&
        canvas
          .getContext('2d')
          .getImageData(0, 0, canvas.width, canvas.height)
          .data.some((x) => x !== 255)
      )
        return true
    }
    return false
  }
  if (['mp4', 'mp3'].includes(ext)) {
    const el = document.createElement(ext === 'mp4' ? 'video' : 'audio')
    const url = URL.createObjectURL(file)
    try {
      if (
        !mediaAllowed({ url, user: 'test', until: Date.now() + 10000 }, url, 'test', Date.now()) ||
        step('ArrowRight', el.tagName) !== 0
      )
        return false
      return await new Promise((resolve) => {
        el.onloadedmetadata = () => (el.currentTime = 1)
        el.onseeked = () => resolve(el.currentTime === 1)
        el.onerror = () => resolve(false)
        el.src = url
      })
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  const sections = await readArchive(file, ext, new AbortController().signal)
  return sections.some((s) => s.rows.flat().some((v) => v.includes('ORCA-CHECK')))
}
document.querySelector('input').onchange = async (e) => {
  for (const file of e.target.files) {
    const ok = await check(file).catch(() => false)
    document.querySelector('pre').textContent += file.name + ' ' + (ok ? 'PASS' : 'FAIL') + '\n'
  }
}
