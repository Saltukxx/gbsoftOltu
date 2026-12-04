import React, { useState } from 'react'
import { ChevronDown, ChevronUp, Pencil, Trash2 } from 'lucide-react'
import clsx from 'clsx'
import { useAuthStore } from '@/stores/authStore'
import { Stamp } from '@/components/ui/Coupon'
import type { Task } from '@/types'
import { PRIORITY_META, STATUS_META, dateFmt, dateTimeFmt, taskNumber } from './taskMeta'

interface TaskCouponProps {
  task: Task
  onStatusUpdate: (task: Task) => void
  onEdit?: (task: Task) => void
  onDelete?: (task: Task) => void
}

const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`

/**
 * One task as a coupon in the coupon book: a stub with the coupon number and
 * due date in carbon figures, the body with title and people, the status
 * stamp, and the completion note as a carbon-copy line underneath.
 */
function TaskCouponImpl({ task, onStatusUpdate, onEdit, onDelete }: TaskCouponProps) {
  const { user } = useAuthStore()
  const [expanded, setExpanded] = useState(false)
  const isAssignee = task.assignees.some((a) => a.id === user?.id)
  const isAssigner = task.assignerId === user?.id
  const canEdit = isAssigner
  const canDelete = user?.role === 'PRESIDENT'
  const canUpdateStatus = isAssignee && task.status !== 'DONE'
  const canViewNote = isAssigner || isAssignee || user?.role === 'PRESIDENT'

  const isOverdue = !!task.dueDate && new Date(task.dueDate) < new Date() && task.status !== 'DONE'
  const status = STATUS_META[task.status] ?? STATUS_META.OPEN
  const priority = PRIORITY_META[task.priority] ?? PRIORITY_META.NORMAL
  const detailsId = `task-details-${task.id}`

  return (
    <li className="border-b border-dashed border-navy-900 last:border-b-0">
      <article aria-labelledby={`task-title-${task.id}`} className="grid sm:grid-cols-[9.5rem_minmax(0,1fr)]">
        {/* Stub */}
        <div className="flex items-center justify-between gap-4 border-b border-dashed border-stock-300 bg-stock-50 px-4 py-2.5 sm:flex-col sm:items-start sm:justify-start sm:gap-3 sm:border-b-0 sm:border-r sm:border-navy-900 sm:py-4">
          <div>
            <p className="label-caps text-2xs text-stock-600">Kupon</p>
            <p className="figure text-lg leading-tight">{taskNumber(task.id)}</p>
          </div>
          <div className="text-right sm:text-left">
            <p className="label-caps text-2xs text-stock-600">Son gün</p>
            {task.dueDate ? (
              <p className={clsx('figure text-lg leading-tight', isOverdue && 'text-stamp-600')}>
                {dateFmt.format(new Date(task.dueDate))}
              </p>
            ) : (
              <p className="text-sm text-stock-600">Belirtilmedi</p>
            )}
          </div>
          {isOverdue && (
            <Stamp tone="red" className="max-sm:hidden">
              Gecikti
            </Stamp>
          )}
        </div>

        {/* Body */}
        <div className="min-w-0 px-4 py-3.5 sm:py-4">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <h3 id={`task-title-${task.id}`} className="min-w-0 flex-1 basis-60 text-[17px] font-semibold leading-snug">
              {task.title}
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              {isOverdue && (
                <Stamp tone="red" className="sm:hidden">
                  Gecikti
                </Stamp>
              )}
              <Stamp tone={priority.tone} title="Öncelik">
                {priority.label}
              </Stamp>
              <Stamp tone={status.tone} pulseKey={task.status} title="Durum">
                {status.label}
              </Stamp>
            </div>
          </div>

          {task.description && !expanded && (
            <p className="mt-1.5 line-clamp-2 text-[15px] text-stock-700">{task.description}</p>
          )}

          <dl className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm sm:gap-x-6">
            <dt className="label-caps pt-0.5 text-2xs text-stock-600">Atayan</dt>
            <dd className="text-navy-900">{fullName(task.assigner)}</dd>
            <dt className="label-caps pt-0.5 text-2xs text-stock-600">Atanan</dt>
            <dd className="text-navy-900">{task.assignees.map(fullName).join(', ') || '—'}</dd>
          </dl>

          {expanded && (
            <div id={detailsId} className="mt-3 space-y-2 border-t border-dashed border-stock-300 pt-3 text-[15px]">
              {task.description && <p className="whitespace-pre-wrap text-stock-700">{task.description}</p>}
              <p className="text-sm text-stock-600">
                Oluşturuldu <span className="figure text-[15px]">{dateTimeFmt.format(new Date(task.createdAt))}</span>
              </p>
              {task.completedAt && (
                <p className="text-sm text-stock-600">
                  Tamamlandı <span className="figure text-[15px]">{dateTimeFmt.format(new Date(task.completedAt))}</span>
                </p>
              )}
            </div>
          )}

          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            {canUpdateStatus && (
              <button
                type="button"
                onClick={() => onStatusUpdate(task)}
                className="btn-secondary h-11 grow sm:h-10 sm:grow-0"
              >
                Durum güncelle
              </button>
            )}
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              aria-controls={expanded ? detailsId : undefined}
              className={clsx('btn-ghost h-11 px-3 sm:h-10', !canUpdateStatus && '-ml-3')}
            >
              {expanded ? 'Daha az' : 'Ayrıntılar'}
              {expanded ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
            </button>
            {(canEdit && onEdit) || (canDelete && onDelete) ? (
              <span className="ml-auto flex items-center gap-1">
                {canEdit && onEdit && (
                  <button
                    type="button"
                    onClick={() => onEdit(task)}
                    className="btn-ghost h-11 w-11 px-0 sm:h-10 sm:w-10"
                    aria-label={`Görevi düzenle: ${task.title}`}
                    title="Düzenle"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
                {canDelete && onDelete && (
                  <button
                    type="button"
                    onClick={() => onDelete(task)}
                    className="btn-ghost h-11 w-11 px-0 hover:text-stamp-600 sm:h-10 sm:w-10"
                    aria-label={`Görevi sil: ${task.title}`}
                    title="Sil"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </span>
            ) : null}
          </div>
        </div>
      </article>

      {task.completionNote && canViewNote && (
        <div className="border-t border-dashed border-carbon-300 bg-carbon-50 px-4 py-2.5 sm:pl-[calc(9.5rem+1rem)]">
          <p className="text-[15px] text-carbon-900">
            <span className="label-caps mr-2 text-2xs text-carbon-700">Tamamlanma notu</span>
            {task.completionNote}
          </p>
        </div>
      )}
    </li>
  )
}

// Re-render only when the task data or callbacks change
export const TaskCoupon = React.memo(TaskCouponImpl, (prev, next) => {
  if (
    prev.task === next.task &&
    prev.onStatusUpdate === next.onStatusUpdate &&
    prev.onEdit === next.onEdit &&
    prev.onDelete === next.onDelete
  ) {
    return true
  }
  const a = prev.task
  const b = next.task
  const taskEqual =
    a.id === b.id &&
    a.status === b.status &&
    a.priority === b.priority &&
    a.title === b.title &&
    a.description === b.description &&
    a.completionNote === b.completionNote &&
    a.dueDate === b.dueDate &&
    a.completedAt === b.completedAt &&
    a.assignerId === b.assignerId &&
    a.assignees.length === b.assignees.length &&
    a.assignees.every((x, i) => x.id === b.assignees[i]?.id)
  return (
    taskEqual &&
    prev.onStatusUpdate === next.onStatusUpdate &&
    prev.onEdit === next.onEdit &&
    prev.onDelete === next.onDelete
  )
})
