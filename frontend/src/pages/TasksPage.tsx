import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@/services/api'
import { websocketService } from '@/services/websocketService'
import { useAuthStore } from '@/stores/authStore'
import { Plus, Search, WifiOff } from 'lucide-react'
import clsx from 'clsx'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { UserRole, usePermission } from '@/components/guards/RoleGuard'
import { PageLoading } from '@/components/ui/LoadingStates'
import { useToast, useNetworkStatus } from '@/components/ui/Toast'
import { EmptyLine, PageHeader } from '@/components/ui/Coupon'
import { TaskCoupon } from '@/components/tasks/TaskCoupon'
import { DeleteTaskDialog, StatusUpdateModal, TaskModal } from '@/components/tasks/TaskDialogs'
import { PRIORITY_LABELS, STATUS_LABELS } from '@/components/tasks/taskMeta'
import type { Task, TaskStatus, TaskPriority, CreateTaskInput, UpdateTaskInput, User as UserType } from '@/types'

type TaskTab = 'assigned-by' | 'assigned-to' | 'all'

interface CouponTabProps {
  id: TaskTab
  active: boolean
  label: string
  count: number
  onSelect: (id: TaskTab) => void
}

/** A tab on top of the coupon book: the active tab joins the book below it */
function CouponTab({ id, active, label, count, onSelect }: CouponTabProps) {
  return (
    <button
      type="button"
      role="tab"
      id={`task-tab-${id}`}
      aria-selected={active}
      aria-controls="task-book"
      tabIndex={active ? 0 : -1}
      onClick={() => onSelect(id)}
      className={clsx(
        'relative -mb-px flex min-h-[44px] shrink-0 items-center gap-2 border border-navy-900 px-4 font-cond text-sm font-bold uppercase tracking-[0.06em] transition-colors',
        active
          ? 'z-10 border-b-coupon bg-coupon text-navy-900'
          : 'border-b-navy-900 bg-stock-100 text-navy-700 hover:bg-navy-50 hover:text-navy-900'
      )}
    >
      {label}
      <span className="figure text-[15px]">{count}</span>
    </button>
  )
}

function TasksPageContent() {
  const [activeTab, setActiveTab] = useState<TaskTab>('assigned-to')
  const [statusFilter, setStatusFilter] = useState<TaskStatus | 'all'>('all')
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | 'all'>('all')
  const [searchTerm, setSearchTerm] = useState('')
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [selectedTask, setSelectedTask] = useState<Task | null>(null)
  const [showStatusModal, setShowStatusModal] = useState(false)
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null)

  const { user } = useAuthStore()
  const { hasRole } = usePermission()
  const queryClient = useQueryClient()
  const toast = useToast()
  const { isOnline } = useNetworkStatus()

  const isPresident = hasRole(UserRole.PRESIDENT)
  const canAssignTasks = hasRole(UserRole.SUPERVISOR)

  // Fetch users for task assignment
  // /api/employees is SUPERVISOR+ (C9); returns Employee[] (distinct key from /api/users)
  const { data: usersResponse } = useQuery({
    queryKey: ['employees', 'task-assignees'],
    queryFn: () => apiClient.get<{ success: boolean; data: any[] }>('/api/employees?limit=100'),
    enabled: canAssignTasks,
    retry: 2,
    meta: { errorTitle: 'Çalışan listesi alınamadı' },
  })

  const users = usersResponse?.data?.map((emp: any) => emp.user).filter((u: UserType) => u.id !== user?.id) || []

  // Fetch tasks based on active tab - optimized queries
  const { data: tasksAssignedBy, isLoading: loadingAssignedBy } = useQuery({
    queryKey: ['tasks', 'assigned-by', statusFilter, priorityFilter],
    queryFn: async () => {
      try {
        return await apiClient.getTasksAssignedBy({
          status: statusFilter !== 'all' ? statusFilter : undefined,
          priority: priorityFilter !== 'all' ? priorityFilter : undefined,
        })
      } catch (err: any) {
        if (err?.code === 'ECONNREFUSED' || !err?.response) {
          throw new Error('Sunucuya bağlanılamıyor')
        }
        throw err
      }
    },
    enabled: (activeTab === 'assigned-by' || (isPresident && activeTab === 'all')) && isOnline,
    refetchOnWindowFocus: false,
    staleTime: 30000, // Consider data fresh for 30 seconds
    retry: (failureCount, error: any) => {
      if (error?.message?.includes('Sunucuya bağlanılamıyor') || !error?.response) {
        return false
      }
      return failureCount < 2
    },
  })

  const { data: tasksAssignedTo, isLoading: loadingAssignedTo } = useQuery({
    queryKey: ['tasks', 'assigned-to', statusFilter, priorityFilter],
    queryFn: async () => {
      try {
        return await apiClient.getTasksAssignedTo({
          status: statusFilter !== 'all' ? statusFilter : undefined,
          priority: priorityFilter !== 'all' ? priorityFilter : undefined,
        })
      } catch (err: any) {
        if (err?.code === 'ECONNREFUSED' || !err?.response) {
          throw new Error('Sunucuya bağlanılamıyor')
        }
        throw err
      }
    },
    enabled: (activeTab === 'assigned-to' || (isPresident && activeTab === 'all')) && isOnline,
    refetchOnWindowFocus: false,
    staleTime: 30000,
    retry: (failureCount, error: any) => {
      if (error?.message?.includes('Sunucuya bağlanılamıyor') || !error?.response) {
        return false
      }
      return failureCount < 2
    },
  })

  const { data: allTasksResponse, isLoading: loadingAll } = useQuery({
    queryKey: ['tasks', 'all', statusFilter, priorityFilter],
    queryFn: async () => {
      try {
        return await apiClient.getAllTasks({
          status: statusFilter !== 'all' ? statusFilter : undefined,
          priority: priorityFilter !== 'all' ? priorityFilter : undefined,
        })
      } catch (err: any) {
        if (err?.code === 'ECONNREFUSED' || !err?.response) {
          throw new Error('Sunucuya bağlanılamıyor')
        }
        throw err
      }
    },
    enabled: isPresident && activeTab === 'all' && isOnline,
    refetchOnWindowFocus: false,
    staleTime: 30000,
    retry: (failureCount, error: any) => {
      if (error?.message?.includes('Sunucuya bağlanılamıyor') || !error?.response) {
        return false
      }
      return failureCount < 2
    },
  })

  const allTasks = allTasksResponse?.data || []

  // Determine which tasks to display
  const tasks =
    activeTab === 'assigned-by'
      ? tasksAssignedBy?.data || []
      : activeTab === 'assigned-to'
      ? tasksAssignedTo?.data || []
      : allTasks

  const isLoading = loadingAssignedBy || loadingAssignedTo || loadingAll

  // Memoize filtered tasks to avoid recalculation on every render
  const filteredTasks = useMemo(() => {
    if (!searchTerm) return tasks
    const searchLower = searchTerm.toLowerCase()
    return tasks.filter((task: Task) => {
      const assigneeNames = task.assignees
        .map((a) => `${a.firstName} ${a.lastName}`)
        .join(' ')
        .toLowerCase()
      return (
        task.title.toLowerCase().includes(searchLower) ||
        task.description?.toLowerCase().includes(searchLower) ||
        `${task.assigner.firstName} ${task.assigner.lastName}`.toLowerCase().includes(searchLower) ||
        assigneeNames.includes(searchLower)
      )
    })
  }, [tasks, searchTerm])

  // WebSocket subscription
  const toastRef = useRef(toast)
  toastRef.current = toast
  // The backend emits to user rooms and to role:president, so the same event can arrive
  // more than once (e.g. PRESIDENT who is also assigner). Dedupe by event + task id.
  const recentTaskEventsRef = useRef<Map<string, number>>(new Map())

  useEffect(() => {
    if (!isOnline) return

    const isDuplicate = (event: string, data: any) => {
      const taskId = data?.task?.id ?? data?.taskId
      if (!taskId) return false
      const key = `${event}:${taskId}`
      const now = Date.now()
      const seen = recentTaskEventsRef.current
      seen.forEach((time, k) => {
        if (now - time > 5000) seen.delete(k)
      })
      if (seen.has(key)) return true
      seen.set(key, now)
      return false
    }

    const handleTaskCreated = (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      if (isDuplicate('created', data)) return
      toastRef.current.success('Yeni görev oluşturuldu', data?.task?.title)
    }

    const handleTaskUpdated = (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      if (isDuplicate('updated', data)) return
      toastRef.current.info('Görev güncellendi', data?.task?.title)
    }

    const handleTaskCompleted = (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      if (isDuplicate('completed', data)) return
      toastRef.current.success('Görev tamamlandı', data?.task?.title)
    }

    const handleTaskDeleted = (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      if (isDuplicate('deleted', data)) return
      toastRef.current.info('Görev silindi', data?.task?.title)
    }

    websocketService.on('task:created', handleTaskCreated)
    websocketService.on('task:updated', handleTaskUpdated)
    websocketService.on('task:completed', handleTaskCompleted)
    websocketService.on('task:deleted', handleTaskDeleted)

    websocketService.addPersistentEmit('task:subscribe')

    return () => {
      websocketService.off('task:created', handleTaskCreated)
      websocketService.off('task:updated', handleTaskUpdated)
      websocketService.off('task:completed', handleTaskCompleted)
      websocketService.off('task:deleted', handleTaskDeleted)
      websocketService.removePersistentEmit('task:subscribe', 'task:unsubscribe')
    }
  }, [isOnline, queryClient])

  // Create task mutation
  const createTaskMutation = useMutation({
    mutationFn: (data: CreateTaskInput) => apiClient.createTask(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      toast.success('Görev başarıyla oluşturuldu')
      setShowCreateModal(false)
    },
    onError: (error: any) => {
      toast.error('Görev oluşturulamadı', error.response?.data?.error || error.message)
    },
  })

  // Update task mutation
  const updateTaskMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateTaskInput }) =>
      apiClient.updateTask(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      toast.success('Görev başarıyla güncellendi')
      setShowEditModal(false)
      setSelectedTask(null)
    },
    onError: (error: any) => {
      toast.error('Görev güncellenemedi', error.response?.data?.error || error.message)
    },
  })

  // Delete task mutation
  const deleteTaskMutation = useMutation({
    mutationFn: (id: string) => apiClient.deleteTask(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      toast.success('Görev başarıyla silindi')
      setShowDeleteModal(false)
      setTaskToDelete(null)
    },
    onError: (error: any) => {
      toast.error('Görev silinemedi', error.response?.data?.error || error.message)
    },
  })

  // Update status mutation
  const updateStatusMutation = useMutation({
    mutationFn: ({ id, status, completionNote }: { id: string; status: TaskStatus; completionNote?: string }) =>
      apiClient.updateTaskStatus(id, { status, completionNote }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      toast.success('Görev durumu güncellendi')
      setShowStatusModal(false)
      setSelectedTask(null)
    },
    onError: (error: any) => {
      toast.error('Durum güncellenemedi', error.response?.data?.error || error.message)
    },
  })

  const handleCreateTask = useCallback(async (data: CreateTaskInput) => {
    await createTaskMutation.mutateAsync(data)
  }, [createTaskMutation])

  const handleEditTask = useCallback((task: Task) => {
    setSelectedTask(task)
    setShowEditModal(true)
  }, [])

  const handleUpdateTask = useCallback(async (data: CreateTaskInput) => {
    if (!selectedTask) return
    await updateTaskMutation.mutateAsync({
      id: selectedTask.id,
      data: data as UpdateTaskInput,
    })
  }, [selectedTask, updateTaskMutation])

  const handleDeleteTask = useCallback((task: Task) => {
    setTaskToDelete(task)
    setShowDeleteModal(true)
  }, [])

  const handleConfirmDelete = useCallback(async () => {
    if (!taskToDelete) return
    await deleteTaskMutation.mutateAsync(taskToDelete.id)
  }, [taskToDelete, deleteTaskMutation])

  const handleStatusUpdate = useCallback((task: Task) => {
    setSelectedTask(task)
    setShowStatusModal(true)
  }, [])

  const handleStatusSubmit = useCallback(async (status: TaskStatus, completionNote?: string) => {
    if (!selectedTask) return
    await updateStatusMutation.mutateAsync({
      id: selectedTask.id,
      status,
      completionNote,
    })
  }, [selectedTask, updateStatusMutation])


  const tabs: { id: TaskTab; label: string; count: number }[] = [
    { id: 'assigned-to', label: 'Bana atanan', count: tasksAssignedTo?.data?.length || 0 },
    ...(canAssignTasks
      ? [{ id: 'assigned-by' as const, label: 'Benim atadıklarım', count: tasksAssignedBy?.data?.length || 0 }]
      : []),
    ...(isPresident ? [{ id: 'all' as const, label: 'Tümü', count: allTasks.length }] : []),
  ]

  // Arrow keys move between tabs (WAI-ARIA tabs pattern)
  const onTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    const index = tabs.findIndex((t) => t.id === activeTab)
    const next = tabs[(index + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]
    setActiveTab(next.id)
    document.getElementById(`task-tab-${next.id}`)?.focus()
  }

  const tabTitle = tabs.find((t) => t.id === activeTab)?.label ?? 'Görevler'

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Görevler"
        meta="Görev atama ve takip"
        actions={
          canAssignTasks ? (
            <button type="button" onClick={() => setShowCreateModal(true)} className="btn-primary h-11 sm:h-10">
              <Plus className="h-5 w-5" aria-hidden="true" />
              Yeni görev
            </button>
          ) : undefined
        }
      />

      {!isOnline && (
        <div className="coupon mb-4 flex items-center gap-3 px-4 py-3" role="status">
          <WifiOff className="h-5 w-5 shrink-0 text-ochre-600" aria-hidden="true" />
          <p>
            <strong className="font-semibold">İnternet bağlantısı yok.</strong>{' '}
            <span className="text-stock-600">Bağlantı gelince görevler yenilenir.</span>
          </p>
        </div>
      )}

      {/* Coupon tabs */}
      <div
        role="tablist"
        aria-label="Görev listeleri"
        onKeyDown={onTabKeyDown}
        className="flex gap-1 overflow-x-auto pl-px pt-px"
      >
        {tabs.map((t) => (
          <CouponTab key={t.id} id={t.id} label={t.label} count={t.count} active={activeTab === t.id} onSelect={setActiveTab} />
        ))}
      </div>

      <section
        id="task-book"
        role="tabpanel"
        aria-labelledby={`task-tab-${activeTab}`}
        className="coupon"
      >
        {/* Filters */}
        <div className="grid gap-3 border-b border-navy-900 px-4 py-3.5 sm:grid-cols-[minmax(0,1fr)_11rem_11rem]">
          <div>
            <label htmlFor="task-search" className="field-label">
              Ara
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stock-500" aria-hidden="true" />
              <input
                id="task-search"
                type="search"
                placeholder="Başlık, açıklama veya kişi"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="input h-11 pl-9 sm:h-10"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:contents">
            <div>
              <label htmlFor="task-status-filter" className="field-label">
                Durum
              </label>
              <select
                id="task-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as TaskStatus | 'all')}
                className="input h-11 sm:h-10"
              >
                <option value="all">Tüm durumlar</option>
                {Object.entries(STATUS_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="task-priority-filter" className="field-label">
                Öncelik
              </label>
              <select
                id="task-priority-filter"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value as TaskPriority | 'all')}
                className="input h-11 sm:h-10"
              >
                <option value="all">Tüm öncelikler</option>
                {Object.entries(PRIORITY_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Coupon book */}
        {isLoading ? (
          <PageLoading />
        ) : filteredTasks.length === 0 ? (
          <EmptyLine>
            {searchTerm || statusFilter !== 'all' || priorityFilter !== 'all'
              ? 'Bu filtrelere uyan görev yok.'
              : 'Görev bulunamadı'}
          </EmptyLine>
        ) : (
          <ul aria-label={tabTitle}>
            {filteredTasks.map((task: Task) => (
              <TaskCoupon
                key={task.id}
                task={task}
                onStatusUpdate={handleStatusUpdate}
                onEdit={canAssignTasks || isPresident ? handleEditTask : undefined}
                onDelete={isPresident ? handleDeleteTask : undefined}
              />
            ))}
          </ul>
        )}
      </section>

      <TaskModal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onSubmit={handleCreateTask}
        users={users}
      />

      <TaskModal
        isOpen={showEditModal}
        onClose={() => {
          setShowEditModal(false)
          setSelectedTask(null)
        }}
        onSubmit={handleUpdateTask}
        users={users}
        task={selectedTask || undefined}
      />

      {selectedTask && (
        <StatusUpdateModal
          isOpen={showStatusModal}
          onClose={() => {
            setShowStatusModal(false)
            setSelectedTask(null)
          }}
          task={selectedTask}
          onSubmit={handleStatusSubmit}
        />
      )}

      <DeleteTaskDialog
        task={taskToDelete}
        open={showDeleteModal}
        pending={deleteTaskMutation.isPending}
        onCancel={() => {
          setShowDeleteModal(false)
          setTaskToDelete(null)
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}

export default function TasksPage() {
  return (
    <ErrorBoundary>
      <TasksPageContent />
    </ErrorBoundary>
  )
}
