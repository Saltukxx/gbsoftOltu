import React, { useEffect, useState } from 'react'
import type { CreateTaskInput, Task, TaskPriority, TaskStatus, User as UserType } from '@/types'
import { CouponDialog } from './CouponDialog'
import { PRIORITY_LABELS, STATUS_LABELS } from './taskMeta'

/* ------------------------------------------------------------------ */
/* Create / edit                                                       */
/* ------------------------------------------------------------------ */

interface TaskModalProps {
  isOpen: boolean
  onClose: () => void
  onSubmit: (data: CreateTaskInput) => Promise<void>
  users: UserType[]
  task?: Task // For edit mode
}

export function TaskModal({ isOpen, onClose, onSubmit, users, task }: TaskModalProps) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState<TaskPriority>('NORMAL')
  const [dueDate, setDueDate] = useState('')
  const [assigneeIds, setAssigneeIds] = useState<string[]>([])
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    if (isOpen) {
      if (task) {
        setTitle(task.title)
        setDescription(task.description || '')
        setPriority(task.priority)
        setDueDate(task.dueDate ? task.dueDate.split('T')[0] : '')
        setAssigneeIds(task.assignees.map((a) => a.id))
      } else {
        setTitle('')
        setDescription('')
        setPriority('NORMAL')
        setDueDate('')
        setAssigneeIds([])
      }
    }
  }, [isOpen, task])

  const handleAssigneeToggle = (userId: string) => {
    setAssigneeIds((prev) => (prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || assigneeIds.length === 0) return

    setIsSubmitting(true)
    try {
      await onSubmit({
        title: title.trim(),
        description: description.trim() || undefined,
        priority,
        dueDate: dueDate || undefined,
        assigneeIds,
      })
      onClose()
    } catch (error) {
      // Error handled by parent
    } finally {
      setIsSubmitting(false)
    }
  }

  const idPrefix = task ? `edit-${task.id}` : 'new-task'

  return (
    <CouponDialog
      open={isOpen}
      onClose={onClose}
      title={task ? 'Görevi düzenle' : 'Yeni görev oluştur'}
      className="sm:max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4 p-4 sm:p-5">
        <div>
          <label htmlFor={`${idPrefix}-title`} className="field-label">
            Başlık <span className="text-stamp-600">*</span>
          </label>
          <input
            id={`${idPrefix}-title`}
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="input h-11"
            maxLength={150}
            required
          />
        </div>

        <div>
          <label htmlFor={`${idPrefix}-desc`} className="field-label">
            Açıklama
          </label>
          <textarea
            id={`${idPrefix}-desc`}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="input h-auto"
            rows={4}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`${idPrefix}-priority`} className="field-label">
              Öncelik
            </label>
            <select
              id={`${idPrefix}-priority`}
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              className="input h-11"
            >
              {Object.entries(PRIORITY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${idPrefix}-due`} className="field-label">
              Bitiş tarihi
            </label>
            <input
              id={`${idPrefix}-due`}
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="input h-11"
            />
          </div>
        </div>

        <fieldset>
          <legend className="field-label">
            Atanacak kişiler <span className="text-stamp-600">*</span>
          </legend>
          <div className="max-h-56 overflow-y-auto border border-navy-900/70">
            {users.length === 0 ? (
              <p className="px-3 py-3 text-sm text-stock-600">Kullanıcı bulunamadı</p>
            ) : (
              <ul>
                {users.map((u) => (
                  <li key={u.id} className="book-row">
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 px-3 py-2 hover:bg-navy-50">
                      <input
                        type="checkbox"
                        checked={assigneeIds.includes(u.id)}
                        onChange={() => handleAssigneeToggle(u.id)}
                        className="h-4 w-4 accent-navy-900"
                      />
                      <span className="min-w-0 text-[15px]">
                        <span className="font-semibold">
                          {u.firstName} {u.lastName}
                        </span>{' '}
                        <span className="break-all text-sm text-stock-600">{u.email}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {assigneeIds.length > 0 && (
            <p className="mt-1.5 text-sm text-stock-600">
              <span className="figure text-[15px]">{assigneeIds.length}</span> kişi seçildi
            </p>
          )}
        </fieldset>

        <div className="flex flex-col-reverse gap-2 border-t border-navy-900 pt-4 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="btn-ghost h-11 sm:h-10">
            İptal
          </button>
          <button
            type="submit"
            disabled={isSubmitting || !title.trim() || assigneeIds.length === 0}
            className="btn-primary h-11 sm:h-10"
          >
            {isSubmitting ? (task ? 'Güncelleniyor…' : 'Oluşturuluyor…') : task ? 'Güncelle' : 'Oluştur'}
          </button>
        </div>
      </form>
    </CouponDialog>
  )
}

/* ------------------------------------------------------------------ */
/* Status update                                                       */
/* ------------------------------------------------------------------ */

interface StatusUpdateModalProps {
  isOpen: boolean
  onClose: () => void
  task: Task
  onSubmit: (status: TaskStatus, completionNote?: string) => Promise<void>
}

const NEXT_STATUSES: Record<TaskStatus, TaskStatus[]> = {
  OPEN: ['IN_PROGRESS', 'BLOCKED'],
  IN_PROGRESS: ['BLOCKED', 'DONE'],
  BLOCKED: ['IN_PROGRESS', 'DONE'],
  DONE: [],
}

export function StatusUpdateModal({ isOpen, onClose, task, onSubmit }: StatusUpdateModalProps) {
  const validNextStatuses = NEXT_STATUSES[task.status] ?? []
  // Default to the first status the select actually shows, so submitting without
  // touching the select sends what the user sees
  const [status, setStatus] = useState<TaskStatus>(validNextStatuses[0] ?? task.status)
  const [completionNote, setCompletionNote] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    if (isOpen) {
      setStatus(NEXT_STATUSES[task.status]?.[0] ?? task.status)
      setCompletionNote('')
    }
  }, [isOpen, task.status])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsSubmitting(true)
    try {
      await onSubmit(status, completionNote.trim() || undefined)
      onClose()
    } catch (error) {
      // Error handled by parent
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <CouponDialog open={isOpen} onClose={onClose} title="Görev durumunu güncelle" subtitle={task.title}>
      <form onSubmit={handleSubmit} className="space-y-4 p-4 sm:p-5">
        <div>
          <label htmlFor="task-status-select" className="field-label">
            Durum
          </label>
          <select
            id="task-status-select"
            value={status}
            onChange={(e) => setStatus(e.target.value as TaskStatus)}
            className="input h-11"
          >
            {validNextStatuses.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>

        {status === 'DONE' && (
          <div>
            <label htmlFor="task-completion-note" className="field-label">
              Tamamlanma notu (isteğe bağlı)
            </label>
            <textarea
              id="task-completion-note"
              value={completionNote}
              onChange={(e) => setCompletionNote(e.target.value)}
              className="input h-auto"
              rows={4}
              maxLength={500}
              placeholder="Görevin nasıl tamamlandığını yazabilirsiniz…"
            />
            <p className="mt-1.5 text-sm text-stock-600">
              Bu notu yalnızca görevi atayan kişi, siz ve Başkan görebilir.
            </p>
            <p className="text-sm text-stock-600">
              <span className="figure text-[15px]">{completionNote.length}</span>/500 karakter
            </p>
          </div>
        )}

        <div className="flex flex-col-reverse gap-2 border-t border-navy-900 pt-4 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="btn-ghost h-11 sm:h-10">
            İptal
          </button>
          <button type="submit" disabled={isSubmitting} className="btn-primary h-11 sm:h-10">
            {isSubmitting ? 'Güncelleniyor…' : 'Güncelle'}
          </button>
        </div>
      </form>
    </CouponDialog>
  )
}

/* ------------------------------------------------------------------ */
/* Delete confirmation                                                 */
/* ------------------------------------------------------------------ */

interface DeleteTaskDialogProps {
  task: Task | null
  open: boolean
  pending: boolean
  onCancel: () => void
  onConfirm: () => void
}

export function DeleteTaskDialog({ task, open, pending, onCancel, onConfirm }: DeleteTaskDialogProps) {
  return (
    <CouponDialog open={open && !!task} onClose={onCancel} title="Görevi sil" className="sm:max-w-md">
      <div className="p-4 sm:p-5">
        <p className="text-[15px]">
          “{task?.title}” görevini silmek istediğinizden emin misiniz? Bu işlem geri alınamaz.
        </p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onCancel} className="btn-ghost h-11 sm:h-10">
            İptal
          </button>
          <button type="button" onClick={onConfirm} disabled={pending} className="btn-danger h-11 sm:h-10">
            {pending ? 'Siliniyor…' : 'Sil'}
          </button>
        </div>
      </div>
    </CouponDialog>
  )
}
