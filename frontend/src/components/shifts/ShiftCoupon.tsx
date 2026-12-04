import React from 'react'
import clsx from 'clsx'
import { useDraggable, useDroppable } from '@dnd-kit/core'
import { StickyNote } from 'lucide-react'
import { Stamp, type StampTone } from '@/components/ui/Coupon'
import type { Shift } from '@/types'

export type DropValidation = { valid: boolean; reason?: string }

export const SHIFT_STATUS: Record<string, { label: string; tone: StampTone }> = {
  SCHEDULED: { label: 'Planlı', tone: 'navy' },
  ACTIVE: { label: 'Sürüyor', tone: 'green' },
  COMPLETED: { label: 'Tamam', tone: 'muted' },
  CANCELLED: { label: 'İptal', tone: 'red' },
}

export const shiftStatus = (status: string) => SHIFT_STATUS[status] ?? { label: status, tone: 'muted' as StampTone }

// Slot hours as carbon figures: "08–16", "16–24", "00–08"
const SLOT_HOURS: Record<string, string> = {
  MORNING: '08–16',
  AFTERNOON: '16–24',
  NIGHT: '00–08',
}

export function slotHours(slot: string, startTime?: string, endTime?: string) {
  if (startTime && endTime) {
    const end = endTime.slice(0, 2) === '00' ? '24' : endTime.slice(0, 2)
    return `${startTime.slice(0, 2)}–${end}`
  }
  return SLOT_HOURS[slot] ?? slot
}

export const employeeName = (shift: Shift) =>
  `${shift.employee.user.firstName} ${shift.employee.user.lastName}`

/* ------------------------------------------------------------------ */
/* A shift coupon: tab with slot time + state stamp, body with person  */
/* ------------------------------------------------------------------ */

interface ShiftCouponProps extends React.HTMLAttributes<HTMLDivElement> {
  shift: Shift
  hours: string
  lifted?: boolean
  draggable?: boolean
}

export const ShiftCoupon = React.forwardRef<HTMLDivElement, ShiftCouponProps>(function ShiftCoupon(
  { shift, hours, lifted, draggable, className, ...rest },
  ref
) {
  const st = shiftStatus(shift.status)
  return (
    <div
      ref={ref}
      {...rest}
      className={clsx(
        'bg-coupon border border-navy-900 text-left select-none',
        draggable ? 'cursor-grab active:cursor-grabbing hover:bg-navy-50' : 'cursor-default',
        lifted && 'shadow-lg',
        className
      )}
    >
      <div className="flex items-center justify-between gap-1.5 border-b border-dashed border-navy-900/50 px-2 py-1">
        <span className="figure text-[15px] leading-none">{hours}</span>
        <Stamp tone={st.tone} pulseKey={shift.status} className="!text-2xs !px-1 !border">
          {st.label}
        </Stamp>
      </div>
      <div className="px-2 pt-1 pb-1.5">
        <p className="text-sm font-semibold leading-tight text-navy-900 break-words">{employeeName(shift)}</p>
        {shift.employee.department && (
          <p className="mt-0.5 text-xs leading-snug text-stock-600 truncate">{shift.employee.department}</p>
        )}
        {shift.notes && (
          <p className="mt-1 flex items-start gap-1 text-xs leading-snug text-navy-700" title={shift.notes}>
            <StickyNote className="mt-px h-3.5 w-3.5 shrink-0" aria-label="Not" />
            <span className="line-clamp-2">{shift.notes}</span>
          </p>
        )}
      </div>
    </div>
  )
})

/* ------------------------------------------------------------------ */
/* Draggable shift (dnd-kit): pointer + keyboard sensors by default    */
/* ------------------------------------------------------------------ */

export function DraggableShift({ shift, hours, disabled }: { shift: Shift; hours: string; disabled: boolean }) {
  // The DragOverlay carries the moving copy; the original stays in place, faded
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: shift.id,
    disabled,
  })

  return (
    <ShiftCoupon
      ref={setNodeRef}
      shift={shift}
      hours={hours}
      draggable={!disabled}
      {...listeners}
      {...attributes}
      className={clsx(isDragging && 'opacity-40')}
    />
  )
}

/* ------------------------------------------------------------------ */
/* Empty slot: an unfilled coupon with a dashed navy outline           */
/* ------------------------------------------------------------------ */

export function EmptySlot({ className }: { className?: string }) {
  return (
    <div
      className={clsx(
        'flex min-h-[44px] items-center justify-center border border-dashed border-navy-400 label-caps !text-navy-500 !text-xs',
        className
      )}
    >
      Boş
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Droppable slot with drop-validation feedback                        */
/* ------------------------------------------------------------------ */

export function DroppableSlot({
  id,
  validation,
  className,
  children,
}: {
  id: string
  validation?: DropValidation
  className?: string
  children: React.ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id })
  const isInvalid = validation?.valid === false
  const isValid = validation?.valid === true

  return (
    <div
      ref={setNodeRef}
      className={clsx(
        'relative flex min-h-[112px] flex-col gap-1.5 p-1.5 transition-colors',
        isOver && isValid && 'bg-carbon-50 outline outline-2 -outline-offset-2 outline-carbon-700',
        isOver && isInvalid && 'bg-stamp-50 outline outline-2 -outline-offset-2 outline-stamp-500',
        isOver && !isValid && !isInvalid && 'bg-navy-50 outline outline-2 -outline-offset-2 outline-navy-900',
        className
      )}
      title={isInvalid ? validation?.reason : undefined}
    >
      {children}
      {isOver && isValid && (
        <p className="label-caps !text-2xs !text-carbon-700">Buraya bırak</p>
      )}
      {isOver && isInvalid && (
        <p className="text-xs font-semibold leading-snug text-stamp-700" role="alert">
          {validation?.reason}
        </p>
      )}
    </div>
  )
}
