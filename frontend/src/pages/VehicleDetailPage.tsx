import { useState, useRef, useMemo, useCallback, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import type { Map as MapboxMap } from 'mapbox-gl'
import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/services/api'
import {
  ArrowLeft,
  Maximize2,
  RefreshCw
} from 'lucide-react'
import clsx from 'clsx'
import { Coupon, EmptyLine, Stamp, type StampTone } from '@/components/ui/Coupon'
import {
  Field,
  FuelBar,
  STATUS_STAMP,
  fuelReading,
  fuelTypeLabel,
  isLowFuel,
  operatorName,
  speedOf,
  vehicleTypeLabel
} from '@/components/vehicles/fleetUi'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { RoleGuard } from '@/components/guards/RoleGuard'
import { ROUTE_ROLES } from '@/utils/roleAccess'
import { PageLoading, LoadingSpinner } from '@/components/ui/LoadingStates'
import { useVehicleLiveData } from '@/hooks/useVehicleLiveData'
import { useLayerPreferences } from '@/hooks/useLayerPreferences'
import { useOptimizedRoutes } from '@/hooks/useOptimizedRoutes'
import { VehicleMapContainer } from '@/components/vehicles/FleetOverview/VehicleMapContainer'
import { LayerToggleGroup } from '@/components/vehicles/LayerToggleGroup'
import { fitBoundsToVehicles } from '@/utils/mapUtils'
import type { VehicleDeckPoint, VehicleRouteSegment } from '@/types/vehicles'
import type { VehicleWithLocation } from '@/hooks/useVehicleLiveData'

/** The detail endpoint also returns maintenance dates (prisma Vehicle) */
type VehicleDetail = VehicleWithLocation & {
  lastMaintenanceDate?: string | null
  nextMaintenanceDate?: string | null
}

interface VehicleTrip {
  id: string
  startedAt: string
  endedAt?: string | null
  distanceKm?: number | null
  fuelUsed?: number | null
  notes?: string | null
}

interface FuelReportRow {
  id: string
  period: string
  consumptionLiters: number
  predictionLiters?: number | null
  efficiency?: number | null
  totalCost?: number | null
}

const dateFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })
const dateTimeFmt = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const num1 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 })
const money = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 })
const DAY_MS = 86400000

/** Maintenance stamp: red when the date has passed, ochre within 7 days */
function maintenanceState(next?: string | null): { label: string; tone: StampTone } | null {
  if (!next) return null
  const days = Math.ceil((new Date(next).getTime() - Date.now()) / DAY_MS)
  if (Number.isNaN(days)) return null
  if (days < 0) return { label: 'Bakım gecikti', tone: 'red' }
  if (days <= 7) return { label: days === 0 ? 'Bakım bugün' : `Bakıma ${days} gün`, tone: 'ochre' }
  return null
}

function VehicleDetailPageContent() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const mapContainerRef = useRef<HTMLDivElement>(null)
  const [hoveredVehicle, setHoveredVehicle] = useState<VehicleDeckPoint | null>(null)
  const [hoverPosition, setHoverPosition] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [mapInstance, setMapInstance] = useState<MapboxMap | null>(null)
  const [routeTimeWindow, setRouteTimeWindow] = useState<'30min' | '1h' | '2h' | '6h' | '24h' | 'all'>('24h')

  // Use persisted layer preferences
  const {
    preferences: layerPreferences,
    updatePreference: updateLayerPreference
  } = useLayerPreferences()

  const showVehicleLayer = layerPreferences.showVehicleLayer
  const showRouteLayer = layerPreferences.showRouteLayer
  const showTripsLayer = layerPreferences.showTripsLayer
  const showRoadNetwork = layerPreferences.showRoadNetwork

  // Fetch vehicle data
  const { data: vehicleResponse, isLoading: isLoadingVehicle } = useQuery({
    queryKey: ['vehicle', id],
    queryFn: () => apiClient.get<{ success: boolean; data: VehicleDetail }>(`/api/vehicles/${id}`),
    enabled: !!id
  })

  // Read-only history for the ruled tables
  const { data: tripsResponse } = useQuery({
    queryKey: ['vehicle-trips', id],
    queryFn: () => apiClient.get<{ success: boolean; data: VehicleTrip[] }>(`/api/vehicles/${id}/routes?limit=10`),
    enabled: !!id,
    staleTime: 60000,
    retry: false
  })
  const { data: fuelReportsResponse } = useQuery({
    queryKey: ['vehicle-fuel-reports', id],
    queryFn: () => apiClient.get<{ success: boolean; data: FuelReportRow[] }>(`/api/vehicles/${id}/fuel-reports`),
    enabled: !!id,
    staleTime: 60000,
    retry: false
  })
  const trips = Array.isArray(tripsResponse?.data) ? tripsResponse.data : []
  const fuelReports = Array.isArray(fuelReportsResponse?.data) ? fuelReportsResponse.data : []

  // Fetch vehicle location history with time window - optimized
  const { data: locationsResponse, isLoading: isLoadingLocations } = useQuery({
    queryKey: ['vehicle-locations', id, routeTimeWindow],
    queryFn: async () => {
      const hours = routeTimeWindow === 'all' ? 168 : 
                    routeTimeWindow === '24h' ? 24 :
                    routeTimeWindow === '6h' ? 6 :
                    routeTimeWindow === '2h' ? 2 :
                    routeTimeWindow === '1h' ? 1 : 0.5
      try {
        return await apiClient.get<{ success: boolean; data: any[] }>(
          `/api/vehicles/locations?vehicleId=${id}&hours=${Math.ceil(hours)}`
        )
      } catch (err: any) {
        if (err?.code === 'ECONNREFUSED' || !err?.response) {
          throw new Error('Sunucuya bağlanılamıyor')
        }
        throw err
      }
    },
    enabled: !!id,
    refetchInterval: 30000, // Reduced to 30 seconds
    refetchOnWindowFocus: false,
    staleTime: 15000, // Consider data fresh for 15 seconds
    retry: (failureCount, error: any) => {
      if (error?.message?.includes('Sunucuya bağlanılamıyor') || !error?.response) {
        return false
      }
      return failureCount < 1
    },
  })

  // apiClient.get already returns the response body: { success, data }
  const vehicle = vehicleResponse?.data
  const locations = useMemo<any[]>(() => locationsResponse?.data || [], [locationsResponse])

  // Get vehicle status helper
  const { getVehicleStatus } = useVehicleLiveData()

  // Stable color assignment
  const getColorIndex = useCallback((vehicleId: string) => {
    let hash = 0
    for (let i = 0; i < vehicleId.length; i++) {
      hash = ((hash << 5) - hash) + vehicleId.charCodeAt(i)
      hash = hash & hash
    }
    return Math.abs(hash) % 10
  }, [])

  // Build vehicle point from current location
  const vehiclePoint = useMemo<VehicleDeckPoint | null>(() => {
    if (!vehicle) return null

    const latestLocation = locations[0] || vehicle.lastLocation
    if (!latestLocation) return null

    if (
      typeof latestLocation.longitude !== 'number' ||
      typeof latestLocation.latitude !== 'number' ||
      Number.isNaN(latestLocation.longitude) ||
      Number.isNaN(latestLocation.latitude)
    ) {
      return null
    }

    const status = getVehicleStatus(vehicle)
    return {
      vehicleId: vehicle.id,
      plateNumber: vehicle.plateNumber,
      position: [latestLocation.longitude, latestLocation.latitude],
      heading: latestLocation.heading ?? 0,
      speed: latestLocation.speed ?? 0,
      recordedAt: latestLocation.recordedAt,
      colorIndex: getColorIndex(vehicle.id),
      status: status.status
    }
  }, [vehicle, locations, getVehicleStatus, getColorIndex])

  // Build route segment from location history
  const rawRouteSegment = useMemo<VehicleRouteSegment | null>(() => {
    if (!vehicle || locations.length < 2) return null

    // Sort by timestamp
    const sortedLocations = locations
      .slice()
      .sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime())

    // Filter and validate coordinates
    const path = sortedLocations
      .map((location) => [location.longitude, location.latitude] as [number, number])
      .filter(
        (coords) =>
          typeof coords[0] === 'number' &&
          typeof coords[1] === 'number' &&
          !Number.isNaN(coords[0]) &&
          !Number.isNaN(coords[1]) &&
          coords[0] >= -180 &&
          coords[0] <= 180 &&
          coords[1] >= -90 &&
          coords[1] <= 90
      )

    if (path.length < 2) return null

    return {
      vehicleId: vehicle.id,
      plateNumber: vehicle.plateNumber,
      path,
      colorIndex: getColorIndex(vehicle.id),
      timestamps: sortedLocations.map((loc) => loc.recordedAt),
      startTime: sortedLocations[0].recordedAt,
      endTime: sortedLocations[sortedLocations.length - 1].recordedAt
    }
  }, [vehicle, locations, getColorIndex])

  // Optimize route to follow roads
  const rawRouteSegments = useMemo(() => (rawRouteSegment ? [rawRouteSegment] : []), [rawRouteSegment])
  const { optimizedRoutes } = useOptimizedRoutes({
    routeSegments: rawRouteSegments,
    enabled: showRouteLayer,
    optimizationLevel: 'full'
  })

  const vehiclePoints = useMemo(() => (vehiclePoint ? [vehiclePoint] : []), [vehiclePoint])
  const alarmVehicleIds = useMemo(
    () => (vehicle && isLowFuel(vehicle) ? new Set([vehicle.id]) : undefined),
    [vehicle]
  )
  const routeSegments = optimizedRoutes

  // Handle vehicle hover
  const handleVehicleHover = useCallback(
    (point: VehicleDeckPoint | null, event: any) => {
      if (point && event) {
        setHoveredVehicle(point)
        if (mapContainerRef.current) {
          const rect = mapContainerRef.current.getBoundingClientRect()
          setHoverPosition({
            x: rect.left + (event.x || 0),
            y: rect.top + (event.y || 0)
          })
        }
      } else {
        setHoveredVehicle(null)
      }
    },
    []
  )

  // Fit bounds to vehicle route
  const handleFitBounds = useCallback(() => {
    if (!mapInstance || vehiclePoints.length === 0) return
    fitBoundsToVehicles(mapInstance, vehiclePoints)
  }, [vehiclePoints, mapInstance])

  // Center map on the vehicle once when both the map and its position are available
  const centeredVehicleRef = useRef<string | null>(null)
  useEffect(() => {
    if (!vehiclePoint || !mapInstance) return
    if (centeredVehicleRef.current === vehiclePoint.vehicleId) return
    centeredVehicleRef.current = vehiclePoint.vehicleId
    mapInstance.flyTo({
      center: vehiclePoint.position,
      zoom: 15,
      duration: 1000
    })
  }, [vehiclePoint, mapInstance])

  if (isLoadingVehicle) {
    return <PageLoading message="Araç verileri yükleniyor..." />
  }

  if (!vehicle) {
    return (
      <div className="mx-auto max-w-xl py-10">
        <Coupon title="Araç Bulunamadı" aside={<Stamp tone="red">Yok</Stamp>}>
          <div className="space-y-4 px-4 py-4">
            <p className="text-[15px] text-stock-700">Belirtilen araç bulunamadı.</p>
            <button onClick={() => navigate('/vehicles')} className="btn-primary">
              Araç Listesine Dön
            </button>
          </div>
        </Coupon>
      </div>
    )
  }

  const status = STATUS_STAMP[getVehicleStatus(vehicle).status]
  const fuelLevel = fuelReading(vehicle)
  const lowFuel = isLowFuel(vehicle)
  const maintenance = maintenanceState(vehicle.nextMaintenanceDate)
  const operator = operatorName(vehicle)
  const recentLocations = locations.slice(0, 10)

  return (
    <div className="space-y-5">
      {/* Top row: back + actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button onClick={() => navigate('/vehicles')} className="btn-ghost -ml-3 max-sm:h-11">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Geri
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleFitBounds}
            className="btn-secondary max-sm:h-11"
            disabled={vehiclePoints.length === 0}
          >
            <Maximize2 className="h-4 w-4" aria-hidden="true" />
            Rotayı Göster
          </button>
          <button onClick={() => window.location.reload()} className="btn-secondary max-sm:h-11">
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Yenile
          </button>
        </div>
      </div>

      {/* Vehicle ticket */}
      <article className="coupon grid grid-cols-1 md:grid-cols-[1fr_17rem]" aria-label="Araç fişi">
        <div className="min-w-0 px-4 py-4 sm:px-6 sm:py-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="figure text-[44px] leading-[0.95] uppercase sm:text-[56px]">{vehicle.plateNumber}</h1>
              <p className="mt-1.5 text-[15px] text-stock-600">
                {vehicleTypeLabel(vehicle.type)} · {vehicle.model || 'Model bilgisi yok'}
              </p>
            </div>
            {maintenance && (
              <Stamp tone={maintenance.tone} tilt size="lg" pulseKey={maintenance.label}>
                {maintenance.label}
              </Stamp>
            )}
          </div>

          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-dashed border-navy-900 pt-4 sm:grid-cols-3">
            <Field label="Yıl">
              {vehicle.year ? <span className="figure text-lg">{vehicle.year}</span> : '—'}
            </Field>
            <Field label="Yakıt Tipi">{fuelTypeLabel(vehicle.fuelType)}</Field>
            <Field label="Depo Kapasitesi">
              {vehicle.fuelCapacity ? (
                <>
                  <span className="figure text-lg">{num1.format(vehicle.fuelCapacity)}</span> L
                </>
              ) : (
                '—'
              )}
            </Field>
            <Field label="Atanmış Operatör">{operator ?? 'Atanmadı'}</Field>
            <Field label="Son Bakım">
              {vehicle.lastMaintenanceDate ? (
                <span className="figure">{dateFmt.format(new Date(vehicle.lastMaintenanceDate))}</span>
              ) : (
                <span className="text-stock-600">Kayıt yok</span>
              )}
            </Field>
            <Field label="Sonraki Bakım">
              {vehicle.nextMaintenanceDate ? (
                <span className="figure">{dateFmt.format(new Date(vehicle.nextMaintenanceDate))}</span>
              ) : (
                <span className="text-stock-600">Planlanmadı</span>
              )}
            </Field>
          </dl>
        </div>

        {/* Stub: live state */}
        <aside className="relative border-t border-dashed border-navy-900 px-4 py-4 sm:px-5 md:border-l md:border-t-0 md:notched">
          <div className="flex items-center justify-between gap-2">
            <h2 className="label-caps">Durum</h2>
            <Stamp tone={status.tone}>{status.label}</Stamp>
          </div>
          <dl className="mt-4 space-y-3.5">
            <Field label="Yakıt Seviyesi">
              <span className="flex items-center gap-3">
                <span className={clsx('figure w-14 text-2xl leading-none', lowFuel && 'text-stamp-600')}>
                  {fuelLevel === null ? '—' : `%${fuelLevel}`}
                </span>
                <FuelBar level={fuelLevel} />
              </span>
              {lowFuel && <Stamp tone="red" className="mt-2">Yakıt düşük</Stamp>}
            </Field>
            <Field label="Hız">
              {vehicle.lastLocation ? (
                <>
                  <span className="figure text-2xl leading-none">{speedOf(vehicle.lastLocation.speed)}</span> km/sa
                </>
              ) : (
                '—'
              )}
            </Field>
            <Field label="Son Güncelleme">
              {vehicle.lastLocation ? (
                <span className="figure">{new Date(vehicle.lastLocation.recordedAt).toLocaleString('tr-TR')}</span>
              ) : (
                <span className="text-stock-600">Konum verisi yok</span>
              )}
            </Field>
            {vehicle.lastLocation && (
              <Field label="Koordinat">
                <span className="figure text-sm">
                  {vehicle.lastLocation.latitude?.toFixed(6)}, {vehicle.lastLocation.longitude?.toFixed(6)}
                </span>
              </Field>
            )}
          </dl>
        </aside>
      </article>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Map Section */}
        <Coupon title="Harita Görünümü" className="lg:col-span-2">
          <div className="flex flex-wrap items-end gap-3 border-b border-dashed border-navy-900 px-4 py-2.5">
            <div>
              <label htmlFor="route-window" className="field-label">
                Zaman aralığı
              </label>
              <select
                id="route-window"
                value={routeTimeWindow}
                onChange={(e) => setRouteTimeWindow(e.target.value as any)}
                className="input h-11 w-auto pr-8 sm:h-9"
              >
                <option value="30min">Son 30 Dakika</option>
                <option value="1h">Son 1 Saat</option>
                <option value="2h">Son 2 Saat</option>
                <option value="6h">Son 6 Saat</option>
                <option value="24h">Son 24 Saat</option>
                <option value="all">Tümü</option>
              </select>
            </div>
            <LayerToggleGroup
              className="sm:ml-auto"
              showVehicleLayer={showVehicleLayer}
              showRouteLayer={showRouteLayer}
              showTripsLayer={showTripsLayer}
              showRoadNetwork={showRoadNetwork}
              onToggleVehicleLayer={() => updateLayerPreference('showVehicleLayer', !showVehicleLayer)}
              onToggleRouteLayer={() => updateLayerPreference('showRouteLayer', !showRouteLayer)}
              onToggleTripsLayer={() => updateLayerPreference('showTripsLayer', !showTripsLayer)}
              onToggleRoadNetwork={() => updateLayerPreference('showRoadNetwork', !showRoadNetwork)}
            />
          </div>

          <div className="relative" ref={mapContainerRef}>
            <VehicleMapContainer
              vehiclePoints={vehiclePoints}
              routeSegments={routeSegments}
              showVehicleLayer={showVehicleLayer}
              showRouteLayer={showRouteLayer}
              showTripsLayer={showTripsLayer}
              showRoadNetwork={showRoadNetwork}
              selectedVehicleId={vehicle.id}
              onVehicleClick={() => {}}
              onVehicleHover={handleVehicleHover}
              hoveredVehicle={hoveredVehicle}
              hoverPosition={hoverPosition}
              center={vehiclePoint?.position || [41.987, 40.540]}
              zoom={15}
              className="h-80 sm:h-96"
              onMapReady={setMapInstance}
              alarmVehicleIds={alarmVehicleIds}
            />
            {isLoadingLocations && (
              <div className="absolute right-2 top-2 flex items-center gap-2 border border-navy-900 bg-coupon px-2.5 py-1.5" role="status">
                <LoadingSpinner size="sm" />
                <span className="label-caps text-xs">Konum verileri yükleniyor...</span>
              </div>
            )}
          </div>
        </Coupon>

        {/* Route summary */}
        <Coupon title="Rota Bilgileri" className="lg:self-start">
          {rawRouteSegment ? (
            <dl className="grid grid-cols-1 gap-y-3.5 px-4 py-4">
              <Field label="Nokta Sayısı">
                <span className="figure text-2xl leading-none">{rawRouteSegment.path.length}</span>
              </Field>
              <Field label="Başlangıç">
                <span className="figure">{new Date(rawRouteSegment.startTime).toLocaleString('tr-TR')}</span>
              </Field>
              <Field label="Son Güncelleme">
                <span className="figure">{new Date(rawRouteSegment.endTime).toLocaleString('tr-TR')}</span>
              </Field>
            </dl>
          ) : (
            <EmptyLine>Seçilen aralıkta rota çizecek kadar konum kaydı yok.</EmptyLine>
          )}
        </Coupon>
      </div>

      {/* Ruled history */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Coupon
          title="Konum Geçmişi"
          aside={
            <span>
              son <span className="figure text-base">{recentLocations.length}</span> kayıt
            </span>
          }
        >
          {recentLocations.length === 0 ? (
            <EmptyLine>Seçilen aralıkta konum kaydı yok.</EmptyLine>
          ) : (
            <div className="overflow-x-auto">
              <table className="table-ruled">
                <thead>
                  <tr>
                    <th scope="col">Zaman</th>
                    <th scope="col" className="text-right">Hız</th>
                    <th scope="col">Koordinat</th>
                  </tr>
                </thead>
                <tbody>
                  {recentLocations.map((loc: any, i: number) => (
                    <tr key={loc.id ?? i}>
                      <td className="whitespace-nowrap">
                        <span className="figure">{dateTimeFmt.format(new Date(loc.recordedAt))}</span>
                      </td>
                      <td className="whitespace-nowrap text-right">
                        <span className="figure">{speedOf(loc.speed)}</span> km/sa
                      </td>
                      <td className="whitespace-nowrap text-sm text-stock-700 tabular-nums">
                        {Number(loc.latitude).toFixed(5)}, {Number(loc.longitude).toFixed(5)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Coupon>

        <div className="space-y-5">
          <Coupon title="Sefer Geçmişi">
            {trips.length === 0 ? (
              <EmptyLine>Kayıtlı sefer yok.</EmptyLine>
            ) : (
              <div className="overflow-x-auto">
                <table className="table-ruled">
                  <thead>
                    <tr>
                      <th scope="col">Başlangıç</th>
                      <th scope="col">Bitiş</th>
                      <th scope="col" className="text-right">Mesafe</th>
                      <th scope="col" className="text-right">Yakıt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trips.map((trip) => (
                      <tr key={trip.id}>
                        <td className="whitespace-nowrap">
                          <span className="figure">{dateTimeFmt.format(new Date(trip.startedAt))}</span>
                        </td>
                        <td className="whitespace-nowrap">
                          {trip.endedAt ? (
                            <span className="figure">{dateTimeFmt.format(new Date(trip.endedAt))}</span>
                          ) : (
                            <Stamp tone="green">Sürüyor</Stamp>
                          )}
                        </td>
                        <td className="whitespace-nowrap text-right">
                          {trip.distanceKm != null ? (
                            <>
                              <span className="figure">{num1.format(trip.distanceKm)}</span> km
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="whitespace-nowrap text-right">
                          {trip.fuelUsed != null ? (
                            <>
                              <span className="figure">{num1.format(trip.fuelUsed)}</span> L
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Coupon>

          <Coupon title="Yakıt Raporları">
            {fuelReports.length === 0 ? (
              <EmptyLine>Bu araç için yakıt raporu yok.</EmptyLine>
            ) : (
              <div className="overflow-x-auto">
                <table className="table-ruled">
                  <thead>
                    <tr>
                      <th scope="col">Dönem</th>
                      <th scope="col" className="text-right">Tüketim</th>
                      <th scope="col" className="text-right">Tahmin</th>
                      <th scope="col" className="text-right">Verim</th>
                      <th scope="col" className="text-right">Maliyet</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fuelReports.map((r) => (
                      <tr key={r.id}>
                        <td className="whitespace-nowrap">
                          <span className="figure">{r.period}</span>
                        </td>
                        <td className="whitespace-nowrap text-right">
                          <span className="figure">{num1.format(r.consumptionLiters)}</span> L
                        </td>
                        <td className="whitespace-nowrap text-right text-stock-700">
                          {r.predictionLiters != null ? `${num1.format(r.predictionLiters)} L` : '—'}
                        </td>
                        <td className="whitespace-nowrap text-right">
                          {r.efficiency != null ? (
                            <>
                              <span className="figure">{num1.format(r.efficiency)}</span> km/L
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="whitespace-nowrap text-right">
                          {r.totalCost != null ? <span className="figure">{money.format(r.totalCost)}</span> : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Coupon>
        </div>
      </div>
    </div>
  )
}

export default function VehicleDetailPage() {
  return (
    <ErrorBoundary>
      <RoleGuard requiredRole={ROUTE_ROLES.vehicles}>
        <VehicleDetailPageContent />
      </RoleGuard>
    </ErrorBoundary>
  )
}

