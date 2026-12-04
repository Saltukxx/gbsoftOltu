import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { ToastProvider } from '@/components/ui/Toast'
import { apiClient } from '@/services/api'
import { useAuthStore } from '@/stores/authStore'
import TasksPage from '@/pages/TasksPage'
import MessagesPage from '@/pages/MessagesPage'

vi.mock('@/stores/authStore', () => ({ useAuthStore: vi.fn() }))

vi.mock('@/services/websocketService', () => ({
  websocketService: {
    on: vi.fn(),
    off: vi.fn(),
    addPersistentEmit: vi.fn(),
    removePersistentEmit: vi.fn(),
    subscribeToMessages: vi.fn(),
    unsubscribeFromMessages: vi.fn(),
    onNewMessage: vi.fn(),
    offNewMessage: vi.fn(),
  },
}))

vi.mock('@/services/api', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(() => Promise.resolve({})),
    put: vi.fn(),
    delete: vi.fn(),
    getTasksAssignedTo: vi.fn(),
    getTasksAssignedBy: vi.fn(),
    getAllTasks: vi.fn(),
    updateTaskStatus: vi.fn(() => Promise.resolve({ success: true })),
  },
}))

const api = apiClient as unknown as Record<string, ReturnType<typeof vi.fn>>
const mockedUseAuthStore = useAuthStore as unknown as ReturnType<typeof vi.fn>

const setUser = (role: string) => {
  const state = {
    user: { id: 'me', firstName: 'Test', lastName: 'User', email: 't@example.com', role },
    isAuthenticated: true,
    accessToken: 'token',
  }
  mockedUseAuthStore.mockImplementation((selector?: (s: typeof state) => unknown) =>
    selector ? selector(state) : state
  )
}

const person = (id: string, firstName: string, lastName: string, role = 'OPERATOR') => ({
  id,
  firstName,
  lastName,
  email: `${id}@example.com`,
  role,
})

const me = person('me', 'Test', 'User')
const boss = person('boss', 'Mehmet', 'Demir', 'SUPERVISOR')

const tasks = [
  {
    id: 'task-aaa111',
    title: 'Kale yolu tuzlaması',
    status: 'IN_PROGRESS',
    priority: 'HIGH',
    description: 'Sabah önce okul önü',
    dueDate: '2099-01-10T00:00:00.000Z',
    assignerId: 'boss',
    assigner: boss,
    assignees: [me],
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-01T08:00:00.000Z',
  },
  {
    id: 'task-bbb222',
    title: 'Aydınlatma kontrolü',
    status: 'DONE',
    priority: 'NORMAL',
    assignerId: 'boss',
    assigner: boss,
    assignees: [me],
    completionNote: 'İki armatür değiştirildi.',
    completedAt: '2026-12-01T10:00:00.000Z',
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
]

function renderPage(page: ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter>{page}</MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  )
}

describe('TasksPage (Kupon ve Mühür)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setUser('OPERATOR')
    api.getTasksAssignedTo.mockResolvedValue({ success: true, data: tasks })
    api.updateTaskStatus.mockResolvedValue({ success: true })
  })

  it('renders each task as a coupon with a status stamp and the carbon-copy completion note', async () => {
    renderPage(<TasksPage />)

    expect(await screen.findByText('Kale yolu tuzlaması')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /Bana atanan/ })).toHaveAttribute('aria-selected', 'true')
    const book = screen.getByRole('list', { name: 'Bana atanan' })
    expect(within(book).getByText('Sürüyor')).toBeInTheDocument()
    expect(within(book).getByText('Tamam')).toBeInTheDocument()
    expect(screen.getByText('İki armatür değiştirildi.')).toBeInTheDocument()
    // Operators cannot create tasks
    expect(screen.queryByRole('button', { name: /Yeni görev/ })).not.toBeInTheDocument()
  })

  it('submits the status shown in the select by default and closes on Escape', async () => {
    const user = userEvent.setup()
    renderPage(<TasksPage />)

    const buttons = await screen.findAllByRole('button', { name: 'Durum güncelle' })
    // Only the unfinished task can be updated
    expect(buttons).toHaveLength(1)
    await user.click(buttons[0])

    const dialog = screen.getByRole('dialog', { name: 'Görev durumunu güncelle' })
    expect(within(dialog).getByLabelText('Durum')).toHaveValue('BLOCKED')
    await user.click(within(dialog).getByRole('button', { name: 'Güncelle' }))
    await waitFor(() =>
      expect(api.updateTaskStatus).toHaveBeenCalledWith('task-aaa111', { status: 'BLOCKED', completionNote: undefined })
    )

    await user.click(screen.getByRole('button', { name: 'Durum güncelle' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('MessagesPage (Kupon ve Mühür)', () => {
  const peer = { id: 'u-2', firstName: 'Mehmet', lastName: 'Kaya', role: 'OPERATOR' }
  const thread = [
    {
      id: 'm2',
      senderId: 'u-2',
      receiverId: 'me',
      type: 'VOICE',
      audioUrl: '/api/messages/m2/audio',
      duration: 27,
      isRead: false,
      createdAt: new Date().toISOString(),
      sender: peer,
      receiver: me,
    },
    {
      id: 'm1',
      senderId: 'me',
      receiverId: 'u-2',
      type: 'TEXT',
      content: 'Zincir hazır',
      isRead: true,
      createdAt: new Date().toISOString(),
      sender: me,
      receiver: peer,
    },
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    setUser('MESSENGER')
    api.get.mockImplementation((url: string) => {
      const path = url.split('?')[0]
      if (path === '/api/messages/conversations')
        return Promise.resolve({
          success: true,
          data: [{ conversationId: 'u-2', otherUser: peer, unreadCount: 1, lastMessage: thread[0] }],
        })
      if (path === '/api/messages') return Promise.resolve({ success: true, data: { messages: thread, pagination: {} } })
      if (path === '/api/messages/contacts') return Promise.resolve({ success: true, data: [peer] })
      return Promise.reject(Object.assign(new Error('not mocked'), { response: { status: 404 } }))
    })
  })

  it('opens a thread with slips, a voice slip with its duration, and marks received messages read', async () => {
    const user = userEvent.setup()
    window.HTMLElement.prototype.scrollIntoView = vi.fn()
    renderPage(<MessagesPage />)

    await user.click(await screen.findByRole('button', { name: /Mehmet Kaya/ }))

    expect(await screen.findByText('Zincir hazır')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sesli mesajı oynat' })).toBeInTheDocument()
    expect(screen.getByText('0:27')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Gönder' })).toBeDisabled()
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/messages/m2/read'))
  })

  it('starts a new conversation from the contact picker', async () => {
    const user = userEvent.setup()
    renderPage(<MessagesPage />)

    await user.click(await screen.findByRole('button', { name: 'Yeni mesaj' }))
    const dialog = screen.getByRole('dialog', { name: 'Yeni mesaj' })
    await user.click(await within(dialog).findByRole('button', { name: /Mehmet Kaya/ }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Mesaj')).toBeInTheDocument()
  })
})
