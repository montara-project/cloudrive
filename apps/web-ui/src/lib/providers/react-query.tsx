import { QueryClientProvider } from '@tanstack/react-query'

import { getQueryClient } from './query-client'

export default function ReactQueryProvider({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={getQueryClient()}>{children}</QueryClientProvider>
}
