import type { StampTone } from '@/components/ui/Coupon'
import type { TaskPriority, TaskStatus } from '@/types'

export const STATUS_META: Record<TaskStatus, { label: string; tone: StampTone }> = {
  OPEN: { label: 'Açık', tone: 'navy' },
  IN_PROGRESS: { label: 'Sürüyor', tone: 'green' },
  BLOCKED: { label: 'Bloke', tone: 'red' },
  DONE: { label: 'Tamam', tone: 'muted' },
}

export const PRIORITY_META: Record<TaskPriority, { label: string; tone: StampTone }> = {
  LOW: { label: 'Düşük', tone: 'muted' },
  NORMAL: { label: 'Normal', tone: 'navy' },
  HIGH: { label: 'Yüksek', tone: 'ochre' },
  CRITICAL: { label: 'Kritik', tone: 'red' },
}

export const STATUS_LABELS = Object.fromEntries(
  Object.entries(STATUS_META).map(([k, v]) => [k, v.label])
) as Record<TaskStatus, string>

export const PRIORITY_LABELS = Object.fromEntries(
  Object.entries(PRIORITY_META).map(([k, v]) => [k, v.label])
) as Record<TaskPriority, string>

/** Short, human-readable coupon number derived from the task id */
export const taskNumber = (id: string) => id.replace(/-/g, '').slice(-6).toUpperCase()

export const dateFmt = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' })
export const dateTimeFmt = new Intl.DateTimeFormat('tr-TR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})
