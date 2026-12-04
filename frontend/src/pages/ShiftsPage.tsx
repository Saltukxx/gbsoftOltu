import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { DndContext, DragEndEvent, DragOverEvent, DragStartEvent, DragOverlay, closestCenter } from '@dnd-kit/core'
import type { Announcements, ScreenReaderInstructions } from '@dnd-kit/core'
import clsx from 'clsx'
import { apiClient } from '@/services/api'
import { websocketService } from '@/services/websocketService'
import { useAuthStore } from '@/stores/authStore'
import {
  Calendar,
  User,
  Search,
  Download,
  RefreshCw,
  RotateCw,
  X,
  Grid3x3,
  CalendarDays,
  BarChart3,
  WifiOff,
  Move,
} from 'lucide-react'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { RoleGuard, usePermission } from '@/components/guards/RoleGuard'
import { PageLoading } from '@/components/ui/LoadingStates'
import { useToast, useNetworkStatus } from '@/components/ui/Toast'
import { Coupon, EmptyLine, PageHeader, Stamp } from '@/components/ui/Coupon'
import {
  DraggableShift,
  DroppableSlot,
  EmptySlot,
  ShiftCoupon,
  employeeName,
  shiftStatus,
  slotHours,
} from '@/components/shifts/ShiftCoupon'
import {
  GenerationResultsDialog,
  GenerationSummaryCoupon,
  type GenerationResults,
} from '@/components/shifts/GenerationResults'
import { WorkloadBook } from '@/components/shifts/WorkloadBook'
import type { Shift, Employee, ShiftSlot } from '@/types'
import { ROUTE_ROLES, SHIFT_EDIT_ROLES } from '@/utils/roleAccess'
import { getErrorCode, getErrorMessage } from '@/utils/errors'

interface SlotMetadata {
  code: string
  label: string
  timeRange: string
  startTime: string
  endTime: string
}

interface ShiftPlannerData {
  shifts: Shift[]
  employees: Employee[]
  slots: SlotMetadata[]
  period: {
    startDate: string
    endDate: string
    week: string
  }
}

type ViewType = 'weekly' | 'monthly' | 'daily' | 'employee' | 'timeline'


// Local-date helpers: `toISOString()` converts to UTC and can shift the day (Turkey is UTC+3)
const formatLocalDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

const parseLocalDate = (value: string) => {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, (month || 1) - 1, day || 1)
}

// Turkish texts for backend shift-validation results (backend messages are English)
const SHIFT_ISSUE_LABELS: Record<string, string> = {
  CONFLICT: 'Çalışanın bu zaman diliminde başka bir vardiyası var',
  DUPLICATE: 'Bu vardiya zaten mevcut',
  REST_HOURS: 'Vardiyalar arasında yeterli dinlenme süresi yok',
  MAX_HOURS: 'Haftalık çalışma saati sınırı aşılıyor',
  AVAILABILITY: 'Çalışan bu zaman diliminde müsait değil',
  CONSECUTIVE_DAYS: 'Ardışık çalışma günü sınırı aşılıyor',
}

const describeShiftIssues = (issues: Array<{ type?: string; message?: string }> | undefined) =>
  (issues || [])
    .map((issue) => (issue.type && SHIFT_ISSUE_LABELS[issue.type]) || issue.message)
    .filter(Boolean)
    .filter((text, index, all) => all.indexOf(text) === index)
    .join(', ')

function ShiftsPageContent() {
  const [selectedWeek, setSelectedWeek] = useState(() => {
    // Monday of the current (local) week; Sunday belongs to the week that started 6 days earlier
    const today = new Date()
    const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7))
    return formatLocalDate(monday)
  })
  const [selectedDate, setSelectedDate] = useState(() => formatLocalDate(new Date()))
  const [selectedEmployee, setSelectedEmployee] = useState<string | null>(null)
  const [viewType, setViewType] = useState<ViewType>('weekly')
  const [isGenerating, setIsGenerating] = useState(false)
  const [draggedShift, setDraggedShift] = useState<Shift | null>(null)
  const [generationResults, setGenerationResults] = useState<GenerationResults | null>(null)
  const [showResults, setShowResults] = useState(false)
  
  // Filter states
  const [filterDepartment, setFilterDepartment] = useState<string>('')
  const [filterStatus, setFilterStatus] = useState<string>('')
  const [filterEmployeeName, setFilterEmployeeName] = useState<string>('')
  const [searchQuery, setSearchQuery] = useState<string>('')
  
  const { hasRole } = usePermission()
  // Edit / AI generation: SUPERVISOR, ADMIN, PRESIDENT (C9). Everyone else is read-only.
  const canManageShifts = hasRole(SHIFT_EDIT_ROLES)
  const queryClient = useQueryClient()
  const toast = useToast()
  const { isOnline } = useNetworkStatus()

  // Fetch shifts and employees data
  // For workload calculations, we need last 4 weeks of data
  const { data: shiftsResponse, isLoading, error } = useQuery({
    queryKey: ['shifts', selectedWeek],
    queryFn: async () => {
      try {
        // Calculate date range: current week + 3 weeks back for workload metrics
        const weekStart = new Date(selectedWeek)
        const fourWeeksAgo = new Date(weekStart)
        fourWeeksAgo.setDate(fourWeeksAgo.getDate() - 21) // 3 weeks back
        
        // Fetch current week data
        const currentWeekData = await apiClient.get<{ success: boolean; data: ShiftPlannerData }>(`/api/shifts?week=${selectedWeek}`)
        
        // Fetch historical data for workload calculations (if not current week)
        let historicalShifts: Shift[] = []
        if (fourWeeksAgo < weekStart) {
          try {
            // Fetch shifts from 4 weeks ago to current week start
            const historicalResponse = await apiClient.get<{ success: boolean; data: ShiftPlannerData }>(
              `/api/shifts?startDate=${fourWeeksAgo.toISOString().split('T')[0]}&endDate=${weekStart.toISOString().split('T')[0]}`
            )
            historicalShifts = historicalResponse.data?.shifts || []
          } catch (histErr) {
            // If historical endpoint doesn't exist or fails, fall back to current week only
            console.warn('Historical shifts not available, using current week only for workload calculations', histErr)
          }
        }
        
        // Merge historical shifts with current week shifts (avoid duplicates by ID)
        const currentShifts = currentWeekData.data?.shifts || []
        const currentShiftIds = new Set(currentShifts.map(s => s.id))
        const uniqueHistoricalShifts = historicalShifts.filter(hs => !currentShiftIds.has(hs.id))
        const allShifts = [...uniqueHistoricalShifts, ...currentShifts]
        
        return {
          ...currentWeekData,
          data: {
            ...currentWeekData.data,
            shifts: allShifts
          }
        }
      } catch (err: any) {
        if (err?.code === 'ECONNREFUSED' || !err?.response) {
          throw new Error('Sunucuya bağlanılamıyor')
        }
        throw err
      }
    },
    enabled: isOnline,
    refetchOnWindowFocus: false,
    staleTime: 30000, // Consider data fresh for 30 seconds
    retry: (failureCount, error: any) => {
      if (error?.message?.includes('Sunucuya bağlanılamıyor') || !error?.response) {
        return false
      }
      return failureCount < 2
    },
    meta: { errorTitle: 'Vardiya verileri alınamadı' },
  })

  const shiftsData = shiftsResponse?.data

  // Generate shifts mutation
  const generateShiftsMutation = useMutation({
    mutationFn: (data: { employees: string[], period: { start_date: string, end_date: string }, constraints: any }) =>
      apiClient.post('/api/shifts/generate', data),
    onSuccess: (response: any) => {
      queryClient.invalidateQueries({ queryKey: ['shifts'] })
      toast.success('Vardiya planı başarıyla oluşturuldu!')
      
      // Store results for display (apiClient already returns the response body)
      if (response?.data) {
        setGenerationResults({
          metrics: response.data.metrics,
          violations: response.data.violations,
          recommendations: response.data.recommendations,
          totalShifts: response.metadata?.totalShifts,
          employeeCount: response.metadata?.employeeCount,
          employeeBreakdown: response.data.employeeBreakdown
        })
        setShowResults(true)
      }
    },
    onError: (error: any) => {
      if (error?.response?.status === 503 || getErrorCode(error) === 'AI_SERVICE_UNAVAILABLE') {
        toast.error('AI servisi şu anda kullanılamıyor', 'Vardiya planı oluşturulamadı. Lütfen daha sonra tekrar deneyin.')
        return
      }
      toast.error('Vardiya planı oluşturulurken hata oluştu', getErrorMessage(error))
    }
  })

  // Update shift mutation
  const updateShiftMutation = useMutation({
    mutationFn: ({ shiftId, updates }: { shiftId: string, updates: Partial<Shift> }) =>
      apiClient.patch(`/api/shifts/${shiftId}`, updates),
    onSuccess: (response: any) => {
      queryClient.invalidateQueries({ queryKey: ['shifts'] })
      const warnings = describeShiftIssues(response?.warnings)
      if (warnings) {
        toast.warning('Vardiya güncellendi (uyarılarla)', warnings)
      } else {
        toast.success('Vardiya güncellendi')
      }
    },
    onError: (error: any) => {
      const data = error?.response?.data
      if (error?.response?.status === 409 && data?.code === 'SHIFT_CONSTRAINT_VIOLATION') {
        toast.error('Vardiya kısıtlamaları ihlal edildi', describeShiftIssues(data.violations) || undefined)
        return
      }
      toast.error('Vardiya güncellenirken hata oluştu', getErrorMessage(error))
    }
  })

  // WebSocket integration
  // Payloads: `shift:updated {shift}`, `shift:bulk-updated {shifts}`, `shift:bulk-deleted {shiftIds}`
  const currentUserId = useAuthStore((state) => state.user?.id)
  const toastRef = useRef(toast)
  toastRef.current = toast

  useEffect(() => {
    if (!isOnline) return

    const handleShiftUpdate = (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['shifts'] })
      // Changes made by this user are already confirmed by the mutation toast
      const actor = data?.updatedBy ?? data?.generatedBy ?? data?.copiedBy
      if (actor && actor === currentUserId) return

      if (data?.shift) {
        const user = data.shift.employee?.user
        toastRef.current.info(
          'Vardiya güncellendi',
          user ? `${user.firstName} ${user.lastName}` : undefined
        )
      } else if (Array.isArray(data?.shifts)) {
        toastRef.current.info('Vardiya planı güncellendi', `${data.shifts.length} vardiya`)
      }
    }

    const handleShiftsDeleted = (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['shifts'] })
      if (data?.deletedBy && data.deletedBy === currentUserId) return
      if (Array.isArray(data?.shiftIds)) {
        toastRef.current.info('Vardiya silindi', `${data.shiftIds.length} vardiya`)
      }
    }

    websocketService.subscribeToShifts()
    websocketService.onShiftUpdate(handleShiftUpdate)
    websocketService.on('shift:bulk-deleted', handleShiftsDeleted)

    return () => {
      websocketService.offShiftUpdate(handleShiftUpdate)
      websocketService.off('shift:bulk-deleted', handleShiftsDeleted)
      websocketService.unsubscribeFromShifts()
    }
  }, [queryClient, isOnline, currentUserId])

  // Filter shifts based on active filters
  const filteredShifts = useCallback(() => {
    if (!shiftsData?.shifts) return []
    
    return shiftsData.shifts.filter(shift => {
      // Department filter
      if (filterDepartment && shift.employee.department !== filterDepartment) {
        return false
      }
      
      // Status filter
      if (filterStatus && shift.status !== filterStatus) {
        return false
      }
      
      // Employee name filter
      if (filterEmployeeName) {
        const fullName = `${shift.employee.user.firstName} ${shift.employee.user.lastName}`.toLowerCase()
        if (!fullName.includes(filterEmployeeName.toLowerCase())) {
          return false
        }
      }
      
      // Search query (searches in employee name, department, notes)
      if (searchQuery) {
        const query = searchQuery.toLowerCase()
        const fullName = `${shift.employee.user.firstName} ${shift.employee.user.lastName}`.toLowerCase()
        const department = shift.employee.department?.toLowerCase() || ''
        const notes = (shift.notes || '').toLowerCase()
        
        if (!fullName.includes(query) && !department.includes(query) && !notes.includes(query)) {
          return false
        }
      }
      
      return true
    })
  }, [shiftsData?.shifts, filterDepartment, filterStatus, filterEmployeeName, searchQuery])

  // Validate if shift can be dropped at destination
  const validateDrop = useCallback((shift: Shift | null, destDay: string, destSlot: string): { valid: boolean; reason?: string } => {
    if (!shift) return { valid: false, reason: 'Vardiya bulunamadı' }
    
    // Check if employee is available for this slot/day
    const employee = shift.employee
    const dayDate = new Date(destDay)
    const dayName = dayDate.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase()
    
    // Check availability ({} / missing = available for all slots)
    const availability: Record<string, string[]> = (employee.availability as any) || {}
    if (Object.keys(availability).length > 0) {
      const dayAvailability = (availability[dayName] || []).map((slot) => String(slot).toLowerCase())
      if (!dayAvailability.includes(destSlot.toLowerCase())) {
        return { valid: false, reason: 'Çalışan bu gün/saatte müsait değil' }
      }
    }
    
    // Check minimum rest hours (12 hours between shifts)
    const currentShifts = filteredShifts().filter(s => 
      s.employee.id === employee.id && s.id !== shift.id
    )
    
    for (const existingShift of currentShifts) {
      const existingDate = new Date(existingShift.day)
      const newDate = new Date(destDay)
      const hoursDiff = Math.abs(newDate.getTime() - existingDate.getTime()) / (1000 * 60 * 60)
      
      if (hoursDiff < 12 && hoursDiff > 0) {
        return { valid: false, reason: 'Minimum 12 saat dinlenme süresi gerekli' }
      }
    }
    
    return { valid: true }
  }, [filteredShifts])

  // Track drag over state for validation feedback
  const [dragOverState, setDragOverState] = useState<{ [key: string]: { valid: boolean; reason?: string } }>({})

  // Drag and drop handling
  const handleDragStart = (event: DragStartEvent) => {
    const shift = filteredShifts().find(s => s.id === event.active.id)
    setDraggedShift(shift || null)
    setDragOverState({})
  }

  const handleDragOver = (event: DragOverEvent) => {
    const { over } = event
    if (!draggedShift || !over) {
      setDragOverState({})
      return
    }

    const dropId = over.id.toString()
    const [destDay, destSlot] = dropId.split('__')
    const validation = validateDrop(draggedShift, destDay, destSlot)

    setDragOverState({
      [dropId]: validation
    })
  }

  const handleDragEnd = (event: DragEndEvent) => {
    setDragOverState({})

    const { active, over } = event

    if (!over || !canManageShifts || !isOnline) {
      if (!isOnline) {
        toast.warning('Offline modda değişiklik yapılamaz', 'Bağlantınızı kontrol edin')
      }
      setDraggedShift(null)
      return
    }

    // Parse destination slot info - format: ${dayKey}__${slot.code}
    const [destDay, destSlot] = over.id.toString().split('__')
    const shift = filteredShifts().find(s => s.id === active.id)

    // Don't update if dropped in the same position
    if (shift && shift.day === destDay && shift.slot === destSlot) {
      setDraggedShift(null)
      return
    }

    if (!shift || !destDay || !destSlot) {
      toast.error('Geçersiz hedef konum', 'Lütfen tekrar deneyin')
      setDraggedShift(null)
      return
    }

    // Validate slot is a valid ShiftSlot
    const validSlots: ShiftSlot[] = ['MORNING', 'AFTERNOON', 'NIGHT']
    if (!validSlots.includes(destSlot as ShiftSlot)) {
      toast.error('Geçersiz vardiya saati', 'Lütfen geçerli bir saat seçin')
      setDraggedShift(null)
      return
    }

    // Validate drop with constraints
    const validation = validateDrop(shift, destDay, destSlot)
    if (!validation.valid) {
      toast.error('Vardiya taşınamadı', validation.reason || 'Kısıtlamalar ihlal edildi')
      setDraggedShift(null)
      return
    }

    // Update shift with ISO date string (YYYY-MM-DD) and enum slot
    updateShiftMutation.mutate({
      shiftId: shift.id,
      updates: {
        day: destDay, // Already in YYYY-MM-DD format from dayKey
        slot: destSlot as ShiftSlot
      }
    })
    
    setDraggedShift(null)
  }

  const generateShifts = async () => {
    if (!canManageShifts) return
    
    setIsGenerating(true)
    try {
      const weekStart = parseLocalDate(selectedWeek)
      const weekEnd = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 6)

      await generateShiftsMutation.mutateAsync({
        // Empty list => backend uses all active employees
        employees: (shiftsData?.employees || []).map((e: Employee) => e.id),
        period: {
          start_date: formatLocalDate(weekStart),
          end_date: formatLocalDate(weekEnd)
        },
        constraints: {
          max_hours_per_week: 40,
          min_rest_hours: 12,
          max_consecutive_days: 6
        }
      })
    } finally {
      setIsGenerating(false)
    }
  }

  // Memoize shift filtering function (now uses filtered shifts)
  const getShiftsByDayAndSlot = useCallback((day: string, slotCode: string) => {
    return filteredShifts().filter(shift => 
      shift.day === day && shift.slot === slotCode
    )
  }, [filteredShifts])

  // Calculate employee workload metrics
  const calculateEmployeeWorkload = useCallback((employeeId: string) => {
    if (!shiftsData?.shifts) return { hours: 0, consecutiveDays: 0, weekendShifts: 0 }
    
    const weekStart = new Date(selectedWeek)
    const weekEnd = new Date(weekStart)
    weekEnd.setDate(weekEnd.getDate() + 6)
    
    // Filter shifts for this specific employee
    const allEmployeeShifts = shiftsData.shifts.filter(s => s.employee.id === employeeId)
    
    // Calculate hours worked THIS WEEK only (for progress bar)
    const thisWeekShifts = allEmployeeShifts.filter(s => {
      const shiftDate = new Date(s.day)
      return shiftDate >= weekStart && shiftDate <= weekEnd
    })
    const hours = thisWeekShifts.length * 8 // Assuming 8-hour shifts
    
    // Calculate consecutive days (using THIS WEEK's shifts)
    const shiftDays = [...new Set(thisWeekShifts.map(s => s.day))].sort()
    let maxConsecutive = 0
    let currentConsecutive = 0
    let lastDate: Date | null = null
    
    shiftDays.forEach(dayStr => {
      const day = new Date(dayStr)
      if (lastDate) {
        const diffDays = Math.floor((day.getTime() - lastDate.getTime()) / (1000 * 60 * 60 * 24))
        if (diffDays === 1) {
          currentConsecutive++
        } else {
          maxConsecutive = Math.max(maxConsecutive, currentConsecutive)
          currentConsecutive = 1
        }
      } else {
        currentConsecutive = 1
      }
      lastDate = day
    })
    maxConsecutive = Math.max(maxConsecutive, currentConsecutive)
    
    // Calculate weekend shifts (last 4 weeks) - use ALL shifts for this calculation
    const fourWeeksAgo = new Date(weekStart)
    fourWeeksAgo.setDate(fourWeeksAgo.getDate() - 28)
    const weekendShifts = allEmployeeShifts.filter(s => {
      const day = new Date(s.day)
      const dayOfWeek = day.getDay()
      return (dayOfWeek === 0 || dayOfWeek === 6) && day >= fourWeeksAgo && day < weekStart
    }).length
    
    return { hours, consecutiveDays: maxConsecutive, weekendShifts }
  }, [shiftsData?.shifts, selectedWeek])


  const weekDays = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar']
  const slots = shiftsData?.slots || []
  const todayKey = formatLocalDate(new Date())

  // Columns of the week: same day keys the drop ids are built from
  const days = useMemo(
    () =>
      weekDays.map((name, dayIndex) => {
        const date = new Date(selectedWeek)
        date.setDate(date.getDate() + dayIndex)
        return { name, date, key: date.toISOString().split('T')[0] }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedWeek]
  )

  const hoursOf = useCallback(
    (code: string) => {
      const meta = slots.find((s) => s.code === code)
      return slotHours(code, meta?.startTime, meta?.endTime)
    },
    [slots]
  )

  const slotLabelOf = useCallback(
    (code: string) => slots.find((s) => s.code === code)?.label ?? code,
    [slots]
  )

  // Screen-reader texts for keyboard drag and drop (dnd-kit defaults are English)
  const dndAccessibility = useMemo(() => {
    const shiftName = (id: string | number) => {
      const shift = shiftsData?.shifts?.find((s) => s.id === id)
      return shift ? employeeName(shift) : 'Vardiya'
    }
    const target = (id: string | number) => {
      const [dayKey, code] = String(id).split('__')
      const day = days.find((d) => d.key === dayKey)
      return `${day ? `${day.name} ` : ''}${slotLabelOf(code)}`
    }
    const screenReaderInstructions: ScreenReaderInstructions = {
      draggable:
        'Vardiyayı almak için boşluk ya da Enter tuşuna basın. Ok tuşlarıyla başka bir gün ya da saate taşıyın; bırakmak için yeniden boşluk ya da Enter, vazgeçmek için Esc tuşuna basın.',
    }
    const announcements: Announcements = {
      onDragStart: ({ active }) => `${shiftName(active.id)} vardiyası alındı.`,
      onDragOver: ({ active, over }) =>
        over ? `${shiftName(active.id)}: ${target(over.id)} üzerinde.` : `${shiftName(active.id)} bir alanın üzerinde değil.`,
      onDragEnd: ({ active, over }) =>
        over ? `${shiftName(active.id)} ${target(over.id)} alanına bırakıldı.` : `${shiftName(active.id)} bırakılmadı.`,
      onDragCancel: ({ active }) => `${shiftName(active.id)} taşıma iptal edildi.`,
    }
    return { screenReaderInstructions, announcements }
  }, [shiftsData?.shifts, days, slotLabelOf])

  const closeResults = useCallback(() => setShowResults(false), [])

  if (isLoading) {
    return <PageLoading message="Vardiya verileri yükleniyor..." />
  }

  if (error) {
    return (
      <div className="coupon max-w-xl p-6">
        <Stamp tone="red" tilt size="lg">Bağlantı yok</Stamp>
        <h2 className="mt-4 font-cond font-extrabold uppercase text-xl">Veriler yüklenemedi</h2>
        <p className="mt-1 text-stock-600">Vardiya verileri alınamadı. Bağlantınızı kontrol edip yeniden deneyin.</p>
        <button
          type="button"
          onClick={() => queryClient.invalidateQueries({ queryKey: ['shifts'] })}
          className="btn-secondary mt-5"
        >
          <RotateCw className="h-4 w-4" aria-hidden="true" />
          Tekrar dene
        </button>
      </div>
    )
  }

  const visibleShifts = filteredShifts()
  const hasFilters = Boolean(filterDepartment || filterStatus || filterEmployeeName || searchQuery)
  const totalCount = visibleShifts.length || shiftsData?.shifts?.length || 0
  const activeCount =
    visibleShifts.filter((s) => s.status === 'ACTIVE').length ||
    shiftsData?.shifts?.filter((s) => s.status === 'ACTIVE').length ||
    0
  const scheduledCount =
    visibleShifts.filter((s) => s.status === 'SCHEDULED').length ||
    shiftsData?.shifts?.filter((s) => s.status === 'SCHEDULED').length ||
    0
  const employeeCount = new Set(visibleShifts.map((s) => s.employee.id)).size || 0
  const emptySlotCount = days.reduce(
    (sum, day) => sum + slots.filter((slot) => getShiftsByDayAndSlot(day.key, slot.code).length === 0).length,
    0
  )
  const readOnly = !canManageShifts || !isOnline
  const shortDate = (d: Date) => d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })
  const weekRange = days.length
    ? `${shortDate(days[0].date)} – ${days[6].date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' })}`
    : ''

  // Export what the planner shows (current week, current filters) as a CSV Excel opens in Turkish
  const exportCsv = () => {
    const rows = [...filteredShifts()].sort(
      (a, b) => a.day.localeCompare(b.day) || slots.findIndex((x) => x.code === a.slot) - slots.findIndex((x) => x.code === b.slot)
    )
    const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const lines = [
      ['Tarih', 'Vardiya', 'Saat', 'Personel', 'Sicil no', 'Departman', 'Durum', 'Not'].map(esc).join(';'),
      ...rows.map((sh) =>
        [
          new Date(sh.day).toLocaleDateString('tr-TR', { timeZone: 'UTC' }),
          slotLabelOf(sh.slot),
          slotHours(sh.slot),
          employeeName(sh),
          sh.employee.employeeNumber ?? '',
          sh.employee.department ?? '',
          shiftStatus(sh.status).label,
          sh.notes ?? '',
        ]
          .map(esc)
          .join(';')
      ),
    ]
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `vardiya-plani-${days[0] ? days[0].date.toISOString().slice(0, 10) : 'hafta'}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const views: Array<{ key: ViewType; label: string; title: string; Icon: typeof Grid3x3 }> = [
    { key: 'weekly', label: 'Haftalık', title: 'Haftalık Görünüm', Icon: Grid3x3 },
    { key: 'monthly', label: 'Aylık', title: 'Aylık Görünüm', Icon: CalendarDays },
    { key: 'daily', label: 'Günlük', title: 'Günlük Detaylı Görünüm', Icon: Calendar },
    { key: 'employee', label: 'Çalışan', title: 'Çalışan Odaklı Görünüm', Icon: User },
    { key: 'timeline', label: 'Zaman çizelgesi', title: 'Zaman Çizelgesi Görünümü', Icon: BarChart3 },
  ]

  const stats: Array<{ key: string; label: string; value: number; stamp?: React.ReactNode }> = [
    {
      key: 'total',
      label: 'Toplam vardiya',
      value: totalCount,
      stamp:
        viewType === 'weekly' && slots.length > 0 && emptySlotCount > 0 ? (
          <Stamp tone="ochre" tilt pulseKey={emptySlotCount}>
            {emptySlotCount} boş
          </Stamp>
        ) : undefined,
    },
    { key: 'active', label: 'Sürüyor', value: activeCount },
    { key: 'scheduled', label: 'Planlı', value: scheduledCount },
    { key: 'employees', label: 'Çalışan', value: employeeCount },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Vardiya Planlama"
        meta={
          <>
            Hafta <span className="figure">{weekRange}</span>
            {' · '}
            {readOnly ? 'yalnızca görüntüleme' : 'vardiyaları sürükleyip başka gün ya da saate bırakın'}
          </>
        }
        actions={
          canManageShifts ? (
            <>
              <button
                type="button"
                className="btn-secondary"
                onClick={exportCsv}
                disabled={filteredShifts().length === 0}
                title="Bu haftanın görünen vardiyalarını CSV olarak indir"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Dışa aktar
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={generateShifts}
                disabled={!isOnline || isGenerating}
                aria-busy={isGenerating}
              >
                {isGenerating ? (
                  <span className="spinner h-4 w-4" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                )}
                Vardiya üret
              </button>
            </>
          ) : undefined
        }
      />

      {!isOnline && (
        <div className="coupon flex flex-wrap items-center gap-3 px-4 py-3" role="status">
          <WifiOff className="h-5 w-5 text-ochre-600" aria-hidden="true" />
          <p className="min-w-0 flex-1">
            <strong className="font-semibold">İnternet bağlantısı yok.</strong>{' '}
            <span className="text-stock-600">Vardiya düzenlemeleri devre dışı.</span>
          </p>
          <Stamp tone="ochre">Çevrimdışı</Stamp>
        </div>
      )}

      {/* View + filters: a tabbed coupon */}
      <section className="coupon" aria-label="Görünüm ve süzgeçler">
        <div className="flex overflow-x-auto overscroll-x-contain snap-x scroll-px-4 border-b border-navy-900 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Görünüm">
          {views.map(({ key, label, title, Icon }) => {
            const active = viewType === key
            return (
              <button
                key={key}
                type="button"
                onClick={(e) => {
                  setViewType(key)
                  e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' })
                }}
                aria-pressed={active}
                title={title}
                className={clsx(
                  'relative inline-flex h-11 shrink-0 snap-start items-center gap-1.5 px-4 font-cond text-sm font-bold uppercase tracking-[0.06em] border-r border-dashed border-navy-900/50',
                  active ? 'bg-navy-900 text-white' : 'text-navy-700 hover:bg-navy-50 hover:text-navy-900'
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
              </button>
            )
          })}
        </div>

        <div className="grid grid-cols-2 gap-3 px-4 py-4 lg:grid-cols-[11rem_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
          <div className="col-span-2 lg:col-span-1">
            {viewType === 'weekly' && (
              <>
                <label htmlFor="shift-period" className="field-label">Hafta başı</label>
                <input
                  id="shift-period"
                  type="date"
                  value={selectedWeek}
                  onChange={(e) => setSelectedWeek(e.target.value)}
                  className="input"
                />
              </>
            )}
            {viewType === 'monthly' && (
              <>
                <label htmlFor="shift-period" className="field-label">Ay</label>
                <input
                  id="shift-period"
                  type="month"
                  value={selectedWeek.substring(0, 7)}
                  onChange={(e) => {
                    const monthStart = new Date(e.target.value + '-01')
                    setSelectedWeek(monthStart.toISOString().split('T')[0])
                  }}
                  className="input"
                />
              </>
            )}
            {viewType === 'daily' && (
              <>
                <label htmlFor="shift-period" className="field-label">Gün</label>
                <input
                  id="shift-period"
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="input"
                />
              </>
            )}
            {viewType === 'employee' && shiftsData?.employees && (
              <>
                <label htmlFor="shift-period" className="field-label">Çalışan seç</label>
                <select
                  id="shift-period"
                  value={selectedEmployee || ''}
                  onChange={(e) => setSelectedEmployee(e.target.value || null)}
                  className="input"
                >
                  <option value="">Tüm Çalışanlar</option>
                  {shiftsData.employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.user?.firstName} {emp.user?.lastName}
                    </option>
                  ))}
                </select>
              </>
            )}
            {viewType === 'timeline' && (
              <>
                <span className="field-label">Dönem</span>
                <p className="flex h-10 items-center text-stock-600">Hafta</p>
              </>
            )}
          </div>

          <div className="col-span-2 lg:col-span-1">
            <label htmlFor="shift-search" className="field-label">Ara</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-navy-500" aria-hidden="true" />
              <input
                id="shift-search"
                type="text"
                placeholder="Çalışan, departman, not…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="input pl-9"
              />
            </div>
          </div>

          <div>
            <label htmlFor="shift-department" className="field-label">Departman</label>
            <select
              id="shift-department"
              value={filterDepartment}
              onChange={(e) => setFilterDepartment(e.target.value)}
              className="input"
            >
              <option value="">Tüm Departmanlar</option>
              {[...new Set(shiftsData?.shifts?.map((s) => s.employee.department).filter(Boolean))].map((dept) => (
                <option key={dept} value={dept}>{dept}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="shift-status" className="field-label">Durum</label>
            <select
              id="shift-status"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="input"
            >
              <option value="">Tüm Durumlar</option>
              <option value="SCHEDULED">Planlı</option>
              <option value="ACTIVE">Sürüyor</option>
              <option value="COMPLETED">Tamamlandı</option>
            </select>
          </div>

          <div className="col-span-2 lg:col-span-1">
            <label htmlFor="shift-employee-name" className="field-label">Çalışan ismi</label>
            <input
              id="shift-employee-name"
              type="text"
              placeholder="Örn. Ayşe"
              value={filterEmployeeName}
              onChange={(e) => setFilterEmployeeName(e.target.value)}
              className="input"
            />
          </div>

          {hasFilters && (
          <div className="col-span-2 lg:col-span-1">
            {(
              <button
                type="button"
                onClick={() => {
                  setFilterDepartment('')
                  setFilterStatus('')
                  setFilterEmployeeName('')
                  setSearchQuery('')
                }}
                className="btn-ghost w-full whitespace-nowrap lg:w-auto"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                Filtreleri temizle
              </button>
            )}
          </div>
          )}
        </div>

        {hasFilters && (
          <p className="border-t border-dashed border-navy-900/50 px-4 py-2 text-sm text-stock-600" role="status">
            <span className="figure">{visibleShifts.length}</span> vardiya gösteriliyor (toplam{' '}
            <span className="figure">{shiftsData?.shifts?.length || 0}</span>)
          </p>
        )}
      </section>

      {/* Counts: a perforated strip */}
      <section aria-label="Vardiya sayıları" className="coupon grid grid-cols-2 lg:grid-cols-4">
        {stats.map((s, i) => (
          <div
            key={s.key}
            className={clsx(
              'relative flex min-h-[104px] flex-col justify-between border-dashed border-navy-900 px-4 py-3 sm:px-5',
              i % 2 === 1 && 'border-l',
              i >= 2 && 'border-t lg:border-t-0',
              i === 2 && 'lg:border-l',
              i > 0 && 'lg:notched'
            )}
          >
            <h2 className="label-caps">{s.label}</h2>
            <div className="flex items-end justify-between gap-2">
              <span className="figure text-[40px] leading-[0.9] sm:text-[48px]">{s.value}</span>
              {s.stamp}
            </div>
          </div>
        ))}
      </section>

      {generationResults && !showResults && (
        <GenerationSummaryCoupon results={generationResults} onOpen={() => setShowResults(true)} />
      )}

      {/* Weekly planner: the coupon book */}
      {viewType === 'weekly' && (
        <section className="coupon" aria-label="Haftalık program">
          <header className="coupon-head">
            <h2>Haftalık program</h2>
            <div className="flex min-h-[24px] items-center gap-2 text-sm" aria-live="polite">
              {draggedShift ? (
                <span className="inline-flex items-center gap-1.5 text-carbon-700 font-semibold">
                  <Move className="h-4 w-4" aria-hidden="true" />
                  {draggedShift.employee.user.firstName} {draggedShift.employee.user.lastName} taşınıyor
                </span>
              ) : readOnly ? (
                <Stamp tone="muted">Salt okunur</Stamp>
              ) : (
                <span className="hidden text-stock-600 md:inline">Klavye: vardiyaya gelip boşluk tuşu, oklar, boşluk</span>
              )}
            </div>
          </header>

          <DndContext
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragEnd={handleDragEnd}
            onDragCancel={() => {
              setDraggedShift(null)
              setDragOverState({})
            }}
            accessibility={dndAccessibility}
          >
            {/* Desktop grid */}
            <div className="hidden md:block overflow-x-auto">
              <div className="grid min-w-[880px] grid-cols-[8.5rem_repeat(7,minmax(0,1fr))]">
                <div className="flex items-end border-b border-r border-navy-900 px-3 py-2">
                  <span className="label-caps !text-xs !text-navy-700">Saat</span>
                </div>
                {days.map((day, dayIndex) => {
                  const isToday = day.key === todayKey
                  return (
                    <div
                      key={day.name}
                      className={clsx(
                        'border-b border-navy-900 px-2.5 py-2',
                        dayIndex > 0 && 'border-l border-l-navy-900/40 border-dashed',
                        isToday && 'bg-navy-900 text-white'
                      )}
                    >
                      <p className={clsx('label-caps !text-xs', isToday && '!text-white')}>{day.name}</p>
                      <p className={clsx('figure text-[15px] leading-tight', isToday && '!text-carbon-200')}>
                        {shortDate(day.date)}
                        {isToday && <span className="sr-only"> (bugün)</span>}
                      </p>
                    </div>
                  )
                })}

                {slots.map((slot, slotIndex) => (
                  <div key={slot.code} className="contents">
                    <div
                      className={clsx(
                        'flex flex-col justify-start gap-0.5 border-r border-navy-900 px-3 py-2.5',
                        slotIndex > 0 && 'border-t border-dashed border-t-navy-900/40'
                      )}
                    >
                      <span className="label-caps">{slot.label}</span>
                      <span className="figure text-xl leading-none">{hoursOf(slot.code)}</span>
                    </div>

                    {days.map((day, dayIndex) => {
                      // Safe droppable ID format: ${dayKey}__${slot.code} to avoid hyphen collisions
                      const dropId = `${day.key}__${slot.code}`
                      const shiftsInSlot = getShiftsByDayAndSlot(day.key, slot.code)
                      return (
                        <DroppableSlot
                          key={dropId}
                          id={dropId}
                          validation={dragOverState[dropId]}
                          className={clsx(
                            dayIndex > 0 && 'border-l border-dashed border-l-navy-900/40',
                            slotIndex > 0 && 'border-t border-dashed border-t-navy-900/40',
                            day.key === todayKey && 'bg-navy-50/50'
                          )}
                        >
                          {shiftsInSlot.length === 0 ? (
                            <EmptySlot className="flex-1" />
                          ) : (
                            shiftsInSlot.map((shift) => (
                              <DraggableShift
                                key={shift.id}
                                shift={shift}
                                hours={hoursOf(shift.slot)}
                                disabled={readOnly}
                              />
                            ))
                          )}
                        </DroppableSlot>
                      )
                    })}
                  </div>
                ))}
              </div>
              {slots.length === 0 && <EmptyLine>Vardiya saatleri tanımlı değil.</EmptyLine>}
            </div>

            <DragOverlay dropAnimation={null}>
              {draggedShift ? <ShiftCoupon shift={draggedShift} hours={hoursOf(draggedShift.slot)} lifted /> : null}
            </DragOverlay>

            {/* Phone: a stack of day coupons */}
            <div className="md:hidden">
              {days.map((day, dayIndex) => {
                const isToday = day.key === todayKey
                return (
                  <section
                    key={day.name}
                    aria-label={day.name}
                    className={clsx(dayIndex > 0 && 'border-t border-navy-900')}
                  >
                    <header
                      className={clsx(
                        'flex items-baseline justify-between gap-3 border-b border-dashed border-navy-900/50 px-4 py-2.5',
                        isToday && 'bg-navy-900'
                      )}
                    >
                      <h3 className={clsx('label-caps !text-sm', isToday && '!text-white')}>
                        {day.name}
                        {isToday && <span className="ml-2 font-semibold normal-case tracking-normal">bugün</span>}
                      </h3>
                      <span className={clsx('figure text-[15px]', isToday && '!text-carbon-200')}>
                        {day.date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}
                      </span>
                    </header>

                    <ul>
                      {slots.map((slot) => {
                        const shiftsInSlot = getShiftsByDayAndSlot(day.key, slot.code)
                        return (
                          <li key={slot.code} className="book-row grid grid-cols-[4.75rem_minmax(0,1fr)] gap-3 px-4 py-2.5">
                            <div className="pt-0.5">
                              <span className="label-caps block !text-xs">{slot.label}</span>
                              <span className="figure block text-lg leading-tight">{hoursOf(slot.code)}</span>
                            </div>
                            <div className="space-y-2">
                              {shiftsInSlot.length === 0 ? (
                                <EmptySlot />
                              ) : (
                                shiftsInSlot.map((shift) => (
                                  <ShiftCoupon key={shift.id} shift={shift} hours={hoursOf(shift.slot)} />
                                ))
                              )}
                            </div>
                          </li>
                        )
                      })}
                    </ul>

                    {slots.length === 0 && <EmptyLine>Bu gün için vardiya yok</EmptyLine>}
                  </section>
                )
              })}
            </div>
          </DndContext>
        </section>
      )}

      {viewType === 'weekly' && shiftsData?.employees && (
        <WorkloadBook employees={shiftsData.employees} workloadOf={calculateEmployeeWorkload} />
      )}

      {viewType === 'monthly' && (
        <Coupon title="Aylık takvim">
          <EmptyLine>Aylık görünüm henüz hazır değil. Haftalık görünümden planlamaya devam edebilirsiniz.</EmptyLine>
        </Coupon>
      )}

      {viewType === 'daily' && (
        <Coupon
          title={
            <h2 className="capitalize">
              {new Date(selectedDate).toLocaleDateString('tr-TR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
            </h2>
          }
        >
          <ul>
            {slots.map((slot) => {
              const dayShifts = shiftsData?.shifts.filter((s) => s.day === selectedDate && s.slot === slot.code) || []
              return (
                <li key={slot.code} className="book-row grid grid-cols-1 gap-3 px-4 py-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
                  <div>
                    <span className="label-caps block">{slot.label}</span>
                    <span className="figure block text-xl leading-tight">{hoursOf(slot.code)}</span>
                  </div>
                  {dayShifts.length > 0 ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                      {dayShifts.map((shift) => (
                        <ShiftCoupon key={shift.id} shift={shift} hours={hoursOf(shift.slot)} />
                      ))}
                    </div>
                  ) : (
                    <EmptySlot className="sm:max-w-xs" />
                  )}
                </li>
              )
            })}
          </ul>
        </Coupon>
      )}

      {viewType === 'employee' && (
        <Coupon title="Çalışan odaklı görünüm">
          {selectedEmployee ? (
            shiftsData?.employees
              .filter((emp) => emp.id === selectedEmployee)
              .map((emp) => {
                const empShifts = shiftsData?.shifts.filter((s) => s.employee.id === emp.id) || []
                const workload = calculateEmployeeWorkload(emp.id)
                return (
                  <div key={emp.id}>
                    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-dashed border-navy-900/50 px-4 py-4">
                      <div>
                        <h3 className="font-cond text-2xl font-extrabold uppercase leading-none">
                          {emp.user?.firstName} {emp.user?.lastName}
                        </h3>
                        <p className="mt-1 text-stock-600">{emp.department}</p>
                      </div>
                      <dl className="grid grid-cols-4 gap-x-6 gap-y-1">
                        {[
                          ['Toplam vardiya', String(empShifts.length)],
                          ['Bu hafta', `${workload.hours} sa`],
                          ['Ardışık gün', String(workload.consecutiveDays)],
                          ['Hafta sonu', String(workload.weekendShifts)],
                        ].map(([label, value]) => (
                          <div key={label}>
                            <dt className="text-xs text-stock-600">{label}</dt>
                            <dd className="figure text-2xl leading-none">{value}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                    {empShifts.length > 0 ? (
                      <table className="table-ruled">
                        <thead>
                          <tr>
                            <th scope="col">Gün</th>
                            <th scope="col">Saat</th>
                            <th scope="col">Not</th>
                            <th scope="col" className="text-right">Durum</th>
                          </tr>
                        </thead>
                        <tbody>
                          {empShifts.map((shift) => {
                            const st = shiftStatus(shift.status)
                            return (
                              <tr key={shift.id}>
                                <td className="figure whitespace-nowrap">{new Date(shift.day).toLocaleDateString('tr-TR')}</td>
                                <td className="whitespace-nowrap">
                                  {slots.find((s) => s.code === shift.slot)?.label}{' '}
                                  <span className="figure">{hoursOf(shift.slot)}</span>
                                </td>
                                <td className="text-stock-700">{shift.notes || ''}</td>
                                <td className="text-right"><Stamp tone={st.tone}>{st.label}</Stamp></td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    ) : (
                      <EmptyLine>Bu çalışan için vardiya yok</EmptyLine>
                    )}
                  </div>
                )
              })
          ) : (
            <EmptyLine>Lütfen bir çalışan seçin</EmptyLine>
          )}
        </Coupon>
      )}

      {viewType === 'timeline' && (
        <Coupon title="Zaman çizelgesi">
          <EmptyLine>Zaman çizelgesi görünümü henüz hazır değil. Haftalık görünümden planlamaya devam edebilirsiniz.</EmptyLine>
        </Coupon>
      )}

      {showResults && generationResults && (
        <GenerationResultsDialog results={generationResults} onClose={closeResults} />
      )}
    </div>
  )
}

export default function ShiftsPage() {
  return (
    <ErrorBoundary>
      <RoleGuard requiredRole={ROUTE_ROLES.shifts}>
        <ShiftsPageContent />
      </RoleGuard>
    </ErrorBoundary>
  )
}
