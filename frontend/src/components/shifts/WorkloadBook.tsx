import clsx from 'clsx'
import { Coupon, Stamp } from '@/components/ui/Coupon'
import type { Employee } from '@/types'

interface Workload {
  hours: number
  consecutiveDays: number
  weekendShifts: number
}

/** Weekly hours, consecutive days and recent weekend load per employee, as a ruled coupon book */
export function WorkloadBook({
  employees,
  workloadOf,
  limit = 6,
}: {
  employees: Employee[]
  workloadOf: (employeeId: string) => Workload
  limit?: number
}) {
  const shown = employees.slice(0, limit)
  if (shown.length === 0) return null

  return (
    <Coupon
      title="Çalışan iş yükü"
      aside={
        <span>
          <span className="figure">{shown.length}</span> / <span className="figure">{employees.length}</span> çalışan
        </span>
      }
    >
      <div
        className="hidden md:grid md:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)_7rem_9rem_7rem] gap-x-4 border-b border-navy-900 px-4 py-2 label-caps !text-xs !text-navy-700"
        aria-hidden="true"
      >
        <span>Çalışan</span>
        <span>Bu hafta</span>
        <span className="text-right">Ardışık gün</span>
        <span className="text-right">Hafta sonu · 4 hafta</span>
        <span className="text-right">Durum</span>
      </div>
      <ul>
        {shown.map((emp) => {
          const workload = workloadOf(emp.id)
          const maxHours = emp.maxHoursPerWeek || 40
          const hoursPercent = Math.min((workload.hours / maxHours) * 100, 100)
          const isOverworked = workload.hours > maxHours
          const isHighConsecutive = workload.consecutiveDays > 5
          const manyWeekends = workload.weekendShifts > 2
          const name = `${emp.user?.firstName ?? ''} ${emp.user?.lastName ?? ''}`.trim()

          return (
            <li
              key={emp.id}
              className="book-row grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 px-4 py-2.5 md:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)_7rem_9rem_7rem] md:items-center"
            >
              <span className="font-semibold min-w-0 truncate">{name}</span>

              <span className="md:hidden justify-self-end">
                {isOverworked ? (
                  <Stamp tone="red">Fazla mesai</Stamp>
                ) : isHighConsecutive || manyWeekends ? (
                  <Stamp tone="ochre">Dikkat</Stamp>
                ) : null}
              </span>

              <div className="col-span-2 md:col-span-1 flex items-center gap-3">
                <div
                  className="relative h-2.5 flex-1 border border-navy-900"
                  role="meter"
                  aria-valuemin={0}
                  aria-valuemax={maxHours}
                  aria-valuenow={workload.hours}
                  aria-label={`${name} bu hafta ${workload.hours} / ${maxHours} saat`}
                >
                  <div
                    className={clsx(
                      'absolute inset-y-0 left-0',
                      isOverworked ? 'bg-stamp-500' : hoursPercent > 80 ? 'bg-ochre-400' : 'bg-carbon-700'
                    )}
                    style={{ width: `${hoursPercent}%` }}
                  />
                </div>
                <span className="figure w-[5.5rem] shrink-0 whitespace-nowrap text-right text-[15px]">
                  <span className={clsx(isOverworked && 'text-stamp-600')}>{workload.hours}</span> / {maxHours} sa
                </span>
              </div>

              <dl className="col-span-2 flex flex-wrap gap-x-6 gap-y-1 text-sm md:contents">
                <div className="flex items-baseline gap-1.5 whitespace-nowrap md:justify-end">
                  <dt className="text-stock-600 md:sr-only">Ardışık gün</dt>
                  <dd className={clsx('figure text-[15px]', isHighConsecutive && '!text-ochre-700')}>
                    {workload.consecutiveDays} gün
                  </dd>
                </div>
                <div className="flex items-baseline gap-1.5 whitespace-nowrap md:justify-end">
                  <dt className="text-stock-600 md:sr-only">Hafta sonu, son 4 hafta</dt>
                  <dd className={clsx('figure text-[15px]', manyWeekends && '!text-ochre-700')}>
                    {workload.weekendShifts} vardiya
                  </dd>
                </div>
              </dl>

              <span className="hidden md:flex justify-end">
                {isOverworked ? (
                  <Stamp tone="red">Fazla mesai</Stamp>
                ) : isHighConsecutive || manyWeekends ? (
                  <Stamp tone="ochre">Dikkat</Stamp>
                ) : (
                  <span className="text-sm text-stock-600">Uygun</span>
                )}
              </span>
            </li>
          )
        })}
      </ul>
    </Coupon>
  )
}
