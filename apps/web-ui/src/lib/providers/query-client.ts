import { QueryClient } from '@tanstack/react-query'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      // Revalidate stale queries, the session included, when the tab regains focus.
      refetchOnWindowFocus: true,
    },
  },
})

/** The app's single query client, shared with the router context. */
export function getQueryClient() {
  return queryClient
}
