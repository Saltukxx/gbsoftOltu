import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { ToastProvider } from '@/components/ui/Toast'
import { apiClient } from '@/services/api'
import { useAuthStore } from '@/stores/authStore'
import ShiftsPage from '@/pages/ShiftsPage'
import MessagesPage from '@/pages/MessagesPage'
import WarehousePage from '@/pages/WarehousePage'

vi.mock('@/stores/authStore', () => ({
  useAuthStore: vi.fn(),
}))

vi.mock('@/services/api', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}))

const mockedGet = apiClient.get as unknown as ReturnType<typeof vi.fn>
const mockedUseAuthStore = useAuthStore as unknown as ReturnType<typeof vi.fn>

const setRole = (role: string) => {
  const state = {
    user: { id: 'me', firstName: 'Test', lastName: 'User', email: 't@example.com', role },
    isAuthenticated: true,
    accessToken: 'token',
  }
  mockedUseAuthStore.mockImplementation((selector?: (s: typeof state) => unknown) =>
    selector ? selector(state) : state
  )
}

const employee = {
  id: 'emp-1',
  userId: 'u-1',
  employeeNumber: 'E1',
  department: 'Temizlik',
  position: 'Personel',
  skills: [],
  performanceScore: 80,
  maxHoursPerWeek: 40,
  availability: {},
  isActive: true,
  user: { id: 'u-1', firstName: 'Ayşe', lastName: 'Yılmaz' },
}

const apiResponses: Record<string, unknown> = {
  '/api/shifts': {
    success: true,
    data: {
      shifts: [
        {
          id: 'shift-1',
          employeeId: 'emp-1',
          day: '2026-12-01',
          slot: 'MORNING',
          status: 'SCHEDULED',
          employee,
        },
      ],
      employees: [employee],
      slots: [{ code: 'MORNING', label: 'Sabah', timeRange: '08:00-16:00', startTime: '08:00', endTime: '16:00' }],
      period: { startDate: '2026-11-30', endDate: '2026-12-06', week: '2026-W49' },
    },
  },
  '/api/messages/conversations': {
    success: true,
    data: [
      {
        conversationId: 'u-2',
        otherUser: { id: 'u-2', firstName: 'Mehmet', lastName: 'Kaya', role: 'OPERATOR' },
        lastMessage: { id: 'm1', content: 'Merhaba', createdAt: new Date().toISOString(), type: 'TEXT' },
        unreadCount: 2,
      },
    ],
  },
  '/api/warehouse/items': { success: true, data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } },
  '/api/warehouse/assignable-users': { success: true, data: [] },
}

function renderPage(page: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter>{page}</MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  )
}

describe('Page Integration Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockedGet.mockImplementation((url: string) => {
      const path = url.split('?')[0]
      if (path in apiResponses) return Promise.resolve(apiResponses[path])
      return Promise.reject(Object.assign(new Error('not mocked'), { response: { status: 404 } }))
    })
  })

  it('renders the shift planner with data (no TDZ crash, single unwrap)', async () => {
    setRole('ADMIN')
    renderPage(<ShiftsPage />)

    expect(await screen.findByText('Vardiya Planlama')).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByText(/Ayşe Yılmaz/).length).toBeGreaterThan(0))
    expect(screen.getByText('Vardiya üret')).toBeInTheDocument()
  })

  it('hides shift generation for read-only roles', async () => {
    setRole('OPERATOR')
    renderPage(<ShiftsPage />)

    expect(await screen.findByText('Vardiya Planlama')).toBeInTheDocument()
    expect(screen.queryByText('Vardiya üret')).not.toBeInTheDocument()
  })

  it('lists conversations by other user (C3)', async () => {
    setRole('MESSENGER')
    renderPage(<MessagesPage />)

    expect(await screen.findByText('Mehmet Kaya')).toBeInTheDocument()
    expect(screen.getByText('Merhaba')).toBeInTheDocument()
  })

  it('loads warehouse checkout users from assignable-users (C4)', async () => {
    setRole('DEPO_KULLANICISI')
    renderPage(<WarehousePage />)

    await waitFor(() =>
      expect(mockedGet).toHaveBeenCalledWith('/api/warehouse/assignable-users')
    )
    expect(mockedGet).not.toHaveBeenCalledWith(expect.stringContaining('/api/employees'))
  })

  it('denies the warehouse page to SUPERVISOR', () => {
    setRole('SUPERVISOR')
    renderPage(<WarehousePage />)
    expect(screen.getByText('Erişim Reddedildi')).toBeInTheDocument()
  })
})
