import { axiosErrorMessage, toastAxiosError } from '@cloudrive/shared/lib'
import { AxiosError } from 'axios'
import { expect, test } from 'bun:test'
import { toast } from 'sonner'

test('upload toasts show only public messages even with proxy errors', () => {
  const config = { url: '/v1/workspaces/ws/drive/b2/upload?key=hidden' }
  const error = new AxiosError('sensitive', 'ERR_NETWORK', config)
  expect(axiosErrorMessage(error)).toContain('No response available')
  error.response = { status: 502, data: { message: 'sensitive' } }
  const original = toast.error
  let shown
  toast.error = (m) => {
    shown = m
  }
  try {
    toastAxiosError(error)
    expect(shown).toBe('Upload failed (HTTP 502).')
    error.response.data.message = 'Backblaze B2 rejected the upload checksum. Retry the upload.'
    toastAxiosError(error)
    expect(shown).toBe(error.response.data.message + ' (HTTP 502)')
  } finally {
    toast.error = original
  }
})

test('generic transport failures have a safe fallback and validation still works', () => {
  const error = new AxiosError('sensitive', 'ETIMEDOUT')
  expect(axiosErrorMessage(error)).toBe('Request timed out.')
  error.code = 'ERR_NETWORK'
  error.response = { status: 0, data: { message: 'sensitive' } }
  expect(axiosErrorMessage(error)).toBe('No response available. Check your connection.')
  error.response = { status: 502, data: '<html>sensitive</html>' }
  expect(axiosErrorMessage(error)).toBe('Request failed (HTTP 502).')
  error.response = { status: 422, data: { message: 'Invalid', errors: [{ message: 'Required' }] } }
  expect(axiosErrorMessage(error)).toBe('Invalid:\nRequired')
})
