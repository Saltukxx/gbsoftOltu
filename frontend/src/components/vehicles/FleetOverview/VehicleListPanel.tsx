import { memo, useCallback, useMemo } from 'react'
import clsx from 'clsx'
import { Search, X } from 'lucide-react'
import { Coupon, EmptyLine, Stamp } from '@/components/ui/Coupon'
import type { VehicleWithLocation } from '@/hooks/useVehicleLiveData'
import {
  FuelBar,
  STATUS_STAMP,
  fuelReading,
  isLowFuel,
  operatorName,
  speedOf,
  vehicleTypeLabel
} from '@/components/vehicles/fleetUi'

export interface VehicleListPanelProps {
  vehicles: VehicleWithLocation[]
  selectedVehicle: VehicleWithLocation | null
  onVehicleSelect: (vehicle: VehicleWithLocation) => void
  onVehicleDeselect: () => void
  getVehicleStatus: (vehicle: VehicleWithLocation) => {
    status: 'ONLINE' | 'IDLE' | 'OFFLINE'
    color: string
    bg: string
  }
  getFuelLevel: (vehicle: VehicleWithLocation) => number
  searchQuery?: string
  onSearchChange?: (query: string) => void
  className?: string
}

/**
 * VehicleListPanel - the fleet coupon book: one ruled row per vehicle
 */
export const VehicleListPanel = memo(function VehicleListPanel({
  vehicles,
  selectedVehicle,
  onVehicleSelect,
  onVehicleDeselect,
  getVehicleStatus,
  searchQuery = '',
  onSearchChange,
  className = ''
}: VehicleListPanelProps) {
  const handleVehicleClick = useCallback(
    (vehicle: VehicleWithLocation) => {
      if (selectedVehicle?.id === vehicle.id) {
        onVehicleDeselect()
      } else {
        onVehicleSelect(vehicle)
      }
    },
    [selectedVehicle, onVehicleSelect, onVehicleDeselect]
  )

  // Filter vehicles based on search query
  const filteredVehicles = useMemo(() => {
    if (!searchQuery.trim()) return vehicles
    const query = searchQuery.toLocaleLowerCase('tr-TR')
    return vehicles.filter(
      (vehicle) =>
        vehicle.plateNumber.toLocaleLowerCase('tr-TR').includes(query) ||
        vehicle.type.toLowerCase().includes(query) ||
        vehicleTypeLabel(vehicle.type).toLocaleLowerCase('tr-TR').includes(query) ||
        vehicle.model?.toLocaleLowerCase('tr-TR').includes(query) ||
        operatorName(vehicle)?.toLocaleLowerCase('tr-TR').includes(query)
    )
  }, [vehicles, searchQuery])

  return (
    <Coupon
      title="Araç Listesi"
      aside={
        <span>
          <span className="figure text-base">{filteredVehicles.length}</span> araç
        </span>
      }
      className={className}
      bodyClassName="flex flex-col"
    >
      {/* Search */}
      {onSearchChange && (
        <div className="relative border-b border-dashed border-navy-900 px-4 py-3">
          <label htmlFor="vehicle-search" className="sr-only">
            Araç ara
          </label>
          <Search
            className="pointer-events-none absolute left-7 top-1/2 h-4 w-4 -translate-y-1/2 text-navy-700"
            aria-hidden="true"
          />
          <input
            id="vehicle-search"
            type="search"
            placeholder="Plaka, tip veya operatör ara"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="input h-11 pl-10 pr-11 sm:h-10"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute right-5 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center text-navy-700 hover:text-navy-900"
              aria-label="Aramayı temizle"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* Vehicle book */}
      {filteredVehicles.length === 0 ? (
        <EmptyLine>{searchQuery ? 'Aramaya uyan araç yok.' : 'Araç bulunamadı'}</EmptyLine>
      ) : (
        <ul className="max-h-[32rem] overflow-y-auto">
          {filteredVehicles.map((vehicle) => {
            const status = STATUS_STAMP[getVehicleStatus(vehicle).status]
            const fuel = fuelReading(vehicle)
            const lowFuel = isLowFuel(vehicle)
            const isSelected = selectedVehicle?.id === vehicle.id
            const operator = operatorName(vehicle)

            return (
              <li key={vehicle.id} className="book-row">
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleVehicleClick(vehicle)}
                  className={clsx(
                    'block w-full px-4 py-3 text-left transition-colors',
                    isSelected
                      ? 'bg-carbon-50 ring-2 ring-inset ring-carbon-700'
                      : 'hover:bg-navy-50/60'
                  )}
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="figure block text-[22px] leading-none uppercase">{vehicle.plateNumber}</span>
                      <span className="mt-1 block truncate text-sm text-stock-600">
                        {vehicleTypeLabel(vehicle.type)}
                        {' · '}
                        {operator ?? 'Operatör atanmadı'}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <Stamp tone={status.tone}>{status.label}</Stamp>
                      {lowFuel && <Stamp tone="red">Yakıt düşük</Stamp>}
                    </span>
                  </span>

                  <span className="mt-2.5 grid grid-cols-[auto_1fr] items-center gap-x-4">
                    <span className="text-sm text-stock-600">
                      <span className="figure text-lg text-carbon-700">
                        {vehicle.lastLocation ? speedOf(vehicle.lastLocation.speed) : '—'}
                      </span>{' '}
                      km/sa
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="w-12 shrink-0 text-right text-sm text-stock-600">
                        <span className={clsx('figure text-lg', lowFuel && 'text-stamp-600')}>
                          {fuel === null ? '—' : `%${fuel}`}
                        </span>
                      </span>
                      <FuelBar level={fuel} />
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </Coupon>
  )
})
