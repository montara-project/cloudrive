import { AxiosError, isAxiosError } from 'axios'
import { toast } from 'sonner'

// Only display known public API messages. A proxy or provider can also send
// JSON with a message containing credentials, internal URLs or markup.
const publicMessages = new Set([
  // Keep in sync with b2Failure in the API connector.
  'Backblaze B2 could not accept the upload. Check the bucket and connection.',
  'Backblaze B2 denied access. Check the application key and bucket read and write permissions.',
  'Backblaze B2 rejected the request signature. Check the region, credentials and server clock.',
  'Backblaze B2 rejected the upload checksum. Retry the upload.',
  'Backblaze B2 rejected the multipart upload. Check the endpoint and file size.',
  'Backblaze B2 could not find the bucket. Check the storage settings.',
  'Backblaze B2 is busy. Try again later.',
  'Backblaze B2 storage limit reached. Check the account limits.',
  'Could not verify whether the file exists on Backblaze B2. Check read access.',
  'The upload ended before all file data was received.',
  'The Backblaze B2 upload was interrupted. Check the connection.',
  'Backblaze B2 did not confirm the upload. Refresh the folder before retrying.',

  'Invalid name or destination folder',
  'Operation unavailable for this file or account',
  'File or destination folder not found',
  'Google Drive quota exceeded. Check available storage or try again later.',
  'Could not connect to storage account',
  'Storage provider could not complete the operation',
  'Upload requires a known size of at most 64 MiB',
])

export function uploadFailure(error: unknown) {
  if (!isAxiosError(error)) return 'Upload failed.'
  const { response, code } = error
  if (response?.status) {
    const { status, data } = response
    if (publicMessages.has(data?.message)) return data.message + ' (HTTP ' + status + ')'
    if (status === 403) return 'Upload denied (HTTP 403).'
    if (status === 413) return 'Upload too large (HTTP 413).'
    if (status === 429) return 'Too many requests (HTTP 429). Try again later.'
    return `Upload failed (HTTP ${status}).`
  }
  if (code === 'ECONNABORTED' || code === 'ETIMEDOUT')
    return 'Upload timed out. Check the destination before retrying.'
  if (code === 'ERR_NETWORK' || error.request)
    return 'No response available. Check the destination before retrying.'
  return 'Upload failed.'
}

interface ErrorItem {
  code: string
  field: string
  message: string
  param: string
}

/** Readable message from an API failure; validation failures list every field message. */
export function axiosErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    if (/\/drive\/[^/?]+\/upload(?:\?|$)/.test(error.config?.url ?? '')) return uploadFailure(error)
    if (!error.response) {
      if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') return 'Request timed out.'
      return 'No response available. Check your connection.'
    }
    const errors: ErrorItem[] = error.response?.data?.errors
    const message = error.response?.data?.message

    if (
      Array.isArray(errors) &&
      errors.length > 0 &&
      errors.every((item) => typeof item?.message === 'string')
    ) {
      const errorMessages = errors.map((error) => error.message).join('\n')
      return `${message || 'Validation failed'}:\n${errorMessages}`
    }

    if (typeof message === 'string' && message.trim()) return message
    return error.response.status
      ? `Request failed (HTTP ${error.response.status}).`
      : 'Request failed.'
  }

  return error instanceof Error ? error.message : 'An error occurred'
}

export function throwAxiosError(error: unknown): never {
  throw new Error(axiosErrorMessage(error))
}

/** Toast the message extracted by {@link axiosErrorMessage}. */
export function toastAxiosError(error: unknown) {
  toast.error(axiosErrorMessage(error))
}

/**
 * The response of a failed request, or undefined when the API was never
 * reached (network error) — lets UI tell the two apart without importing axios.
 */
export function errorResponse<T>(error: unknown): { data?: T } | undefined {
  return error instanceof AxiosError && error.response
    ? { data: error.response.data as T }
    : undefined
}
