import { AxiosError } from 'axios'
import { toast } from 'sonner'

interface ErrorItem {
  code: string
  field: string
  message: string
  param: string
}

/** Readable message from an API failure; validation failures list every field message. */
export function axiosErrorMessage(error: unknown): string {
  if (error instanceof AxiosError) {
    const errors: ErrorItem[] = error.response?.data?.errors
    const message = error.response?.data?.message

    if (errors && errors.length > 0) {
      const errorMessages = errors.map((error) => error.message).join('\n')
      return `${message || 'Validation failed'}:\n${errorMessages}`
    }

    return message || 'An error unknown occurred'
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
