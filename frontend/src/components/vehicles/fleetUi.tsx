import clsx from 'clsx'
import { MapPinOff } from 'lucide-react'
import type { StampTone } from '@/components/ui/Coupon'
import type { VehicleWithLocation } from '@/hooks/useVehicleLiveData'

/* Shared vocabulary for the fleet pages (vehicles, vehicle detail, route optimization). */

export const VEHICLE_TYPE_LABEL: Record<string, string> = {
  TRUCK: 'Kamyon',
  CAR: 'Binek araç',
  MOTORCYCLE: 'Motosiklet',
  HEAVY_MACHINERY: 'İş makinesi',
  AMBULANCE: 'Ambulans',
  FIRE_TRUCK: 'İtfaiye aracı',
}

export const FUEL_TYPE_LABEL: Record<string, string> = {
  GASOLINE: 'Benzin',
  DIESEL: 'Dizel',
  ELECTRIC: 'Elektrik',
  HYBRID: 'Hibrit',
}

export const vehicleTypeLabel = (type?: string) => (type ? VEHICLE_TYPE_LABEL[type] ?? type : '—')
export const fuelTypeLabel = (type?: string) => (type ? FUEL_TYPE_LABEL[type.toUpperCase()] ?? type : '—')

export type LiveStatus = 'ONLINE' | 'IDLE' | 'OFFLINE'

export const STATUS_STAMP: Record<LiveStatus, { label: string; tone: StampTone }> = {
  ONLINE: { label: 'Çevrimiçi', tone: 'green' },
  IDLE: { label: 'Boşta', tone: 'navy' },
  OFFLINE: { label: 'Çevrimdışı', tone: 'muted' },
}

export const LOW_FUEL_PERCENT = 20

/** Fuel level from the last telemetry event, or null when the vehicle has never reported one. */
export function fuelReading(vehicle: Pick<VehicleWithLocation, 'lastTelemetry'> | null | undefined): number | null {
  const value = vehicle?.lastTelemetry?.fuelLevel
  return typeof value === 'number' && !Number.isNaN(value) ? Math.round(value) : null
}

export function isLowFuel(vehicle: Pick<VehicleWithLocation, 'lastTelemetry'> | null | undefined) {
  const level = fuelReading(vehicle)
  return level !== null && level < LOW_FUEL_PERCENT
}

export function operatorName(vehicle: { assignedOperator?: { user?: { firstName: string; lastName: string } } } | null | undefined) {
  const user = vehicle?.assignedOperator?.user
  return user ? `${user.firstName} ${user.lastName}` : null
}

export const speedOf = (speed?: number | null) => (typeof speed === 'number' && !Number.isNaN(speed) ? Math.round(speed) : 0)

export function hasMapboxToken() {
  const token = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN as string | undefined
  return !!token && !token.includes('your-') && !token.includes('token-here')
}

/* ------------------------------------------------------------------ */

/** Thin navy fuel gauge; stamp red under 20%. */
export function FuelBar({ level, className }: { level: number | null; className?: string }) {
  const low = level !== null && level < LOW_FUEL_PERCENT
  return (
    <span
      className={clsx('block h-1.5 w-full border', low ? 'border-stamp-500' : 'border-navy-900', className)}
      role="img"
      aria-label={level === null ? 'Yakıt verisi yok' : `Yakıt %${level}`}
    >
      {level !== null && (
        <span
          className={clsx('block h-full', low ? 'bg-stamp-500' : 'bg-navy-900')}
          style={{ width: `${Math.max(0, Math.min(100, level))}%` }}
        />
      )}
    </span>
  )
}

/** Honest replacement for the map canvas when Mapbox cannot run. */
export function MapUnavailable({
  reason,
  note = 'Liste ve telemetri verileri çalışmaya devam ediyor.',
  className
}: {
  reason: 'token' | 'error'
  /** What still works without the map */
  note?: string
  className?: string
}) {
  return (
    <div
      role="status"
      className={clsx(
        'flex h-full w-full flex-col items-center justify-center gap-3 border border-dashed border-navy-400 bg-stock-50 px-6 py-8 text-center',
        className
      )}
    >
      <MapPinOff className="h-6 w-6 text-navy-700" aria-hidden="true" />
      <p className="label-caps text-base">Harita yüklenemedi</p>
      <p className="max-w-sm text-[15px] text-stock-700">
        {reason === 'token'
          ? `Mapbox erişim anahtarı tanımlı değil (VITE_MAPBOX_ACCESS_TOKEN). ${note}`
          : `Harita sunucusuna ulaşılamadı. Bağlantıyı kontrol edip sayfayı yenileyin. ${note}`}
      </p>
    </div>
  )
}

/** A label/value pair inside a coupon; value side carries figures. */
export function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={clsx('min-w-0', className)}>
      <dt className="field-label mb-0.5">{label}</dt>
      <dd className="text-[15px] text-navy-900">{children}</dd>
    </div>
  )
}
