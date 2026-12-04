import { memo, useMemo } from 'react'
import clsx from 'clsx'
import { Stamp } from '@/components/ui/Coupon'
import type { VehicleWithLocation } from '@/hooks/useVehicleLiveData'
import { isLowFuel } from '@/components/vehicles/fleetUi'

export interface VehicleSummaryHeaderProps {
  vehicles: VehicleWithLocation[]
  getVehicleStatus: (vehicle: VehicleWithLocation) => {
    status: 'ONLINE' | 'IDLE' | 'OFFLINE'
    color: string
    bg: string
  }
  className?: string
}

/**
 * VehicleSummaryHeader - the fleet coupon strip: real counts, perforated, stamp on the exception
 */
export const VehicleSummaryHeader = memo(function VehicleSummaryHeader({
  vehicles,
  getVehicleStatus,
  className = ''
}: VehicleSummaryHeaderProps) {
  const stats = useMemo(() => {
    const online = vehicles.filter((v) => getVehicleStatus(v).status === 'ONLINE').length
    const idle = vehicles.filter((v) => getVehicleStatus(v).status === 'IDLE').length
    const offline = vehicles.filter((v) => getVehicleStatus(v).status === 'OFFLINE').length
    const lowFuel = vehicles.filter((v) => isLowFuel(v)).length

    return {
      total: vehicles.length,
      online,
      idle,
      offline,
      lowFuel
    }
  }, [vehicles, getVehicleStatus])

  const cells: { key: string; title: string; figure: number; caption: string; stamp?: string }[] = [
    {
      key: 'total',
      title: 'Toplam Araç',
      figure: stats.total,
      caption: 'Kayıtlı, aktif filo',
      stamp: stats.lowFuel > 0 ? `${stats.lowFuel} yakıt düşük` : undefined
    },
    { key: 'online', title: 'Aktif', figure: stats.online, caption: 'Son 5 dakikada konum verdi' },
    { key: 'idle', title: 'Boşta', figure: stats.idle, caption: '5–30 dakikadır konum yok' },
    {
      key: 'offline',
      title: 'Çevrimdışı',
      figure: stats.offline,
      caption: 'Konum yok ya da 30 dakikadan eski'
    }
  ]

  return (
    <section aria-label="Filo özeti" className={clsx('coupon grid grid-cols-2 lg:grid-cols-4', className)}>
      {cells.map((c, i) => (
        <article
          key={c.key}
          className={clsx(
            'relative flex flex-col gap-1 px-3.5 py-3 sm:px-5 sm:py-4 border-dashed border-navy-900',
            i % 2 === 1 && 'border-l',
            i >= 2 && 'border-t lg:border-t-0',
            i === 2 && 'lg:border-l',
            i > 0 && 'lg:notched'
          )}
        >
          <h2 className="label-caps">{c.title}</h2>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <span className="figure text-[40px] sm:text-[48px] leading-[0.9]">{c.figure}</span>
            {c.stamp && (
              <Stamp tone="red" pulseKey={c.stamp}>
                {c.stamp}
              </Stamp>
            )}
          </div>
          <p className="text-sm text-stock-600">{c.caption}</p>
        </article>
      ))}
    </section>
  )
})
