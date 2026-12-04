import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import App from './App.tsx'
import { showGlobalToast } from '@/components/ui/Toast'
import { getErrorMessage } from '@/utils/errors'
import './index.css'

// Validate environment configuration
import { validateEnvironment } from '@/utils/envValidation'
validateEnvironment()

// TanStack Query v5 removed per-query onError: queries opt into an error toast via
// `meta: { errorTitle: '...', errorLevel?: 'error' | 'warning' }`.
const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => {
      const meta = query.meta as { errorTitle?: string; errorLevel?: 'error' | 'warning' } | undefined
      if (!meta?.errorTitle) return
      // Background refetch failures for data already on screen are not worth a toast
      if (query.state.data !== undefined) return
      // Rate limits and "server unreachable" are surfaced by the pages themselves
      const status = (error as any)?.response?.status
      if (status === 429 || /^Sunucuya (bağlanılamıyor|ulaşılamıyor)/.test(error?.message ?? '')) return
      showGlobalToast({
        type: meta.errorLevel ?? 'error',
        title: meta.errorTitle,
        message: getErrorMessage(error),
      })
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      retry: (failureCount, error: any) => {
        const status = error?.response?.status ?? error?.status
        if (status === 401 || status === 403 || status === 404) return false
        return failureCount < 2
      },
    },
  },
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter
        future={{
          v7_startTransition: true,
          v7_relativeSplatPath: true,
        }}
      >
        <App />
        <Toaster
          position="top-right"
          toastOptions={{
            duration: 4000,
            style: {
              background: '#363636',
              color: '#fff',
            },
            success: {
              duration: 3000,
            },
            error: {
              duration: 5000,
            },
          }}
        />
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
)