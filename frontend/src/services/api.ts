import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios'
import { useAuthStore } from '@/stores/authStore'

// Default to a relative base URL so the Vite dev proxy (/api -> backend) is used.
// Set VITE_API_URL to call the backend directly (e.g. in production builds).
export const API_BASE_URL: string = import.meta.env.VITE_API_URL || ''

// Endpoints for which a 401 must NOT trigger a token refresh
const NO_REFRESH_URLS = ['/auth/refresh', '/auth/login', '/auth/logout']

class ApiClient {
  private client: AxiosInstance
  // Single-flight refresh: concurrent 401s share one refresh request
  private refreshPromise: Promise<string | null> | null = null

  constructor() {
    this.client = axios.create({
      baseURL: API_BASE_URL,
      timeout: 30000,
      headers: {
        'Content-Type': 'application/json',
      },
    })

    this.setupInterceptors()
  }

  private refreshAccessToken(): Promise<string | null> {
    if (!this.refreshPromise) {
      this.refreshPromise = useAuthStore
        .getState()
        .refreshAuth()
        .then(() => useAuthStore.getState().accessToken)
        .finally(() => {
          this.refreshPromise = null
        })
    }
    return this.refreshPromise
  }

  // Backend may rotate tokens transparently and send them back as headers (C8)
  private storeRotatedTokens(response: AxiosResponse | undefined) {
    const headers = response?.headers as Record<string, any> | undefined
    if (!headers) return
    const newAccess = headers['x-new-access-token']
    const newRefresh = headers['x-new-refresh-token']
    if (newAccess) {
      const state = useAuthStore.getState()
      if (state.isAuthenticated) {
        useAuthStore.setState({
          accessToken: newAccess,
          refreshToken: newRefresh || state.refreshToken,
        })
      }
    }
  }

  private setupInterceptors() {
    // Request interceptor - add auth token
    this.client.interceptors.request.use(
      (config) => {
        const token = useAuthStore.getState().accessToken
        if (token) {
          config.headers.Authorization = `Bearer ${token}`
        }
        return config
      },
      (error) => Promise.reject(error)
    )

    // Response interceptor - token rotation headers and auth errors
    this.client.interceptors.response.use(
      (response) => {
        this.storeRotatedTokens(response)
        return response
      },
      async (error) => {
        const originalRequest = error.config

        // Handle network errors (backend not reachable)
        if (!error.response) {
          console.error('Network error - backend may not be reachable:', {
            url: error.config?.url,
            baseURL: error.config?.baseURL,
            message: error.message,
            code: error.code,
          })
          return Promise.reject(new Error('Sunucuya ulaşılamıyor. Lütfen bağlantınızı kontrol edin.'))
        }

        this.storeRotatedTokens(error.response)

        const url: string = originalRequest?.url || ''
        if (NO_REFRESH_URLS.some((u) => url.includes(u))) {
          return Promise.reject(error)
        }

        if (error.response.status === 401 && originalRequest && !originalRequest._retry) {
          originalRequest._retry = true

          try {
            const newToken = await this.refreshAccessToken()
            if (!newToken) throw new Error('Token refresh failed')
            originalRequest.headers.Authorization = `Bearer ${newToken}`
            return this.client(originalRequest)
          } catch (refreshError) {
            // refreshAuth already logged the user out
            if (window.location.pathname !== '/login') {
              window.location.href = '/login'
            }
            return Promise.reject(refreshError)
          }
        }

        return Promise.reject(error)
      }
    )
  }

  // Generic request method
  async request<T = any>(config: AxiosRequestConfig): Promise<T> {
    const response = await this.client(config)
    return response.data
  }

  // HTTP methods
  async get<T = any>(url: string, config?: AxiosRequestConfig): Promise<T> {
    return this.request({ ...config, method: 'GET', url })
  }

  async post<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<T> {
    return this.request({ ...config, method: 'POST', url, data })
  }

  async put<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<T> {
    return this.request({ ...config, method: 'PUT', url, data })
  }

  async patch<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<T> {
    return this.request({ ...config, method: 'PATCH', url, data })
  }

  async delete<T = any>(url: string, config?: AxiosRequestConfig): Promise<T> {
    return this.request({ ...config, method: 'DELETE', url })
  }

  // File upload
  async uploadFile<T = any>(url: string, file: File, config?: AxiosRequestConfig): Promise<T> {
    const formData = new FormData()
    formData.append('file', file)

    return this.request({
      ...config,
      method: 'POST',
      url,
      data: formData,
      headers: {
        ...config?.headers,
        'Content-Type': 'multipart/form-data',
      },
    })
  }

  // Task endpoints
  async createTask(data: {
    title: string
    description?: string
    priority?: string
    dueDate?: string
    assigneeIds: string[]
  }) {
    return this.post<{ success: boolean; message: string; data: any }>('/api/tasks', data)
  }

  async updateTask(id: string, data: {
    title?: string
    description?: string
    priority?: string
    dueDate?: string
    assigneeIds?: string[]
  }) {
    return this.patch<{ success: boolean; message: string; data: any }>(`/api/tasks/${id}`, data)
  }

  async deleteTask(id: string) {
    return this.delete<{ success: boolean; message: string }>(`/api/tasks/${id}`)
  }

  async getTasksAssignedBy(filters?: { status?: string; priority?: string }) {
    const params = new URLSearchParams()
    if (filters?.status) params.append('status', filters.status)
    if (filters?.priority) params.append('priority', filters.priority)
    return this.get<{ success: boolean; data: any[] }>(`/api/tasks/assigned-by?${params.toString()}`)
  }

  async getTasksAssignedTo(filters?: { status?: string; priority?: string }) {
    const params = new URLSearchParams()
    if (filters?.status) params.append('status', filters.status)
    if (filters?.priority) params.append('priority', filters.priority)
    return this.get<{ success: boolean; data: any[] }>(`/api/tasks/assigned-to?${params.toString()}`)
  }

  async getAllTasks(filters?: {
    status?: string
    priority?: string
    assignerId?: string
    assigneeId?: string
    dueDateFrom?: string
    dueDateTo?: string
  }) {
    const params = new URLSearchParams()
    if (filters?.status) params.append('status', filters.status)
    if (filters?.priority) params.append('priority', filters.priority)
    if (filters?.assignerId) params.append('assignerId', filters.assignerId)
    if (filters?.assigneeId) params.append('assigneeId', filters.assigneeId)
    if (filters?.dueDateFrom) params.append('dueDateFrom', filters.dueDateFrom)
    if (filters?.dueDateTo) params.append('dueDateTo', filters.dueDateTo)
    return this.get<{ success: boolean; data: any[] }>(`/api/tasks?${params.toString()}`)
  }

  async getTaskById(id: string) {
    return this.get<{ success: boolean; data: any }>(`/api/tasks/${id}`)
  }

  async updateTaskStatus(id: string, data: { status: string; completionNote?: string }) {
    return this.patch<{ success: boolean; message: string; data: any }>(`/api/tasks/${id}/status`, data)
  }

  // Route optimization endpoints
  async optimizeRoute(data: {
    vehicleId: string
    vehicleRouteId?: string
    nodes: Array<{
      id: string
      position: [number, number]
      priority?: number
      metadata?: Record<string, any>
    }>
    startPosition: [number, number]
    vehicle?: {
      id?: string
      fuelType?: 'gasoline' | 'diesel' | 'electric' | 'hybrid'
      fuelCapacity?: number
      averageSpeed?: number
      fuelConsumptionRate?: number
    }
    options?: {
      algorithm?: 'nearest_neighbor' | 'genetic' | 'ant_colony' | 'hybrid'
      maxIterations?: number
      populationSize?: number
      mutationRate?: number
      timeLimitMs?: number
      priorityWeight?: number
      fuelOptimization?: boolean
    }
    saveToDatabase?: boolean
  }) {
    return this.post<{
      success: boolean
      data: {
        optimizationId?: string
        best: {
          sequence: Array<{
            id: string
            position: [number, number]
            priority: number
            metadata?: Record<string, any>
          }>
          totalDistance: number
          totalTime: number
          fuelCost: number
          efficiency: number
        }
        metadata: {
          algorithm: string
          pattern: string
          optimizationTimeMs: number
          parameters: any
          savings: {
            distance: {
              original?: number
              optimized: number
              saved?: number
              savedPercent?: number
            }
            time: {
              original?: number
              optimized: number
              saved?: number
              savedPercent?: number
            }
            fuel: {
              original?: number
              optimized: number
              saved?: number
              savedPercent?: number
            }
          }
        }
      }
    }>('/api/routes/optimize', data)
  }

  async getOptimizationHistory(vehicleId?: string, limit?: number) {
    const params = new URLSearchParams()
    if (vehicleId) params.append('vehicleId', vehicleId)
    if (limit) params.append('limit', limit.toString())
    return this.get<{
      success: boolean
      data: Array<any>
    }>(`/api/routes/optimize/history?${params.toString()}`)
  }

  async getOptimizationById(id: string) {
    return this.get<{
      success: boolean
      data: any
    }>(`/api/routes/optimize/${id}`)
  }

  async markOptimizationAsApplied(id: string) {
    return this.patch<{
      success: boolean
      data: any
    }>(`/api/routes/optimize/${id}/apply`)
  }

  async getOptimizationStats(vehicleId?: string) {
    const params = new URLSearchParams()
    if (vehicleId) params.append('vehicleId', vehicleId)
    return this.get<{
      success: boolean
      data: {
        totalOptimizations: number
        appliedOptimizations: number
        avgDistanceSavingsPercent: number
        avgTimeSavingsPercent: number
        avgFuelSavingsPercent: number
      }
    }>(`/api/routes/optimize/stats?${params.toString()}`)
  }

  async getAvailableAlgorithms() {
    return this.get<{
      success: boolean
      data: {
        algorithms: Array<{
          id: string
          name: string
          description: string
          complexity: string
          recommended: string
          speed: string
        }>
      }
    }>('/api/routes/optimize/algorithms')
  }
}

export const apiClient = new ApiClient()