import { useState, useRef, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import mapboxgl from 'mapbox-gl'
import {
  Filter,
  RefreshCw,
  MapPin,
  Maximize2,
  X,
  Navigation,
  ArrowRight
} from 'lucide-react'
import clsx from 'clsx'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { RoleGuard, UserRole, usePermission } from '@/components/guards/RoleGuard'
import { PageLoading, ConnectionStatus } from '@/components/ui/LoadingStates'
import { useNetworkStatus } from '@/components/ui/Toast'
import { useVehicleLiveData } from '@/hooks/useVehicleLiveData'
import { useLayerPreferences } from '@/hooks/useLayerPreferences'
import { useOptimizedRoutes } from '@/hooks/useOptimizedRoutes'
import { LayerToggleGroup } from '@/components/vehicles/LayerToggleGroup'
import { VehicleMapContainer } from '@/components/vehicles/FleetOverview/VehicleMapContainer'
import { VehicleListPanel } from '@/components/vehicles/FleetOverview/VehicleListPanel'
import { VehicleSummaryHeader } from '@/components/vehicles/FleetOverview/VehicleSummaryHeader'
import { useRoutePlanner, RoutePlannerUI } from '@/components/map/RoutePlanner'
import { fitBoundsToVehicles } from '@/utils/mapUtils'
import { ROUTE_ROLES } from '@/utils/roleAccess'
import type { VehicleDeckPoint, VehicleRouteSegment } from '@/types/vehicles'
import { Coupon, PageHeader, Stamp } from '@/components/ui/Coupon'
import {
  Field,
  FuelBar,
  STATUS_STAMP,
  fuelReading,
  isLowFuel,
  operatorName,
  speedOf,
  vehicleTypeLabel
} from '@/components/vehicles/fleetUi'

// Set Mapbox access token with validation
const mapboxToken = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN
if (!mapboxToken || mapboxToken.includes('your-') || mapboxToken.includes('token-here')) {
  console.error('⚠️ Mapbox token is missing or invalid. Maps will not work.')
} else {
  mapboxgl.accessToken = mapboxToken
}

function VehiclesPageContent() {
  const navigate = useNavigate()
  const mapContainerRef = useRef<HTMLDivElement>(null)
  const [hoveredVehicle, setHoveredVehicle] = useState<VehicleDeckPoint | null>(null)
  const [hoverPosition, setHoverPosition] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [searchQuery, setSearchQuery] = useState('')
  const [routePlannerEnabled, setRoutePlannerEnabled] = useState(false)

  // Use persisted layer preferences
  const {
    preferences: layerPreferences,
    updatePreference: updateLayerPreference
  } = useLayerPreferences()

  const showVehicleLayer = layerPreferences.showVehicleLayer
  const showRouteLayer = layerPreferences.showRouteLayer
  const showTripsLayer = layerPreferences.showTripsLayer
  const showRoadNetwork = layerPreferences.showRoadNetwork

  const { hasRole } = usePermission()
  const canViewAll = hasRole(UserRole.OPERATOR)
  const { isOnline } = useNetworkStatus()

  // Stable map center and zoom to prevent re-initialization
  const mapCenter = useMemo<[number, number]>(() => [41.987, 40.540], []) // Oltu, Erzurum
  const mapZoom = useMemo(() => 13, [])

  // Fetch and manage vehicle data
  const {
    vehicles,
    locationHistory,
    isLoading,
    error,
    selectedVehicle,
    setSelectedVehicle,
    getVehicleStatus,
    getFuelLevel
  } = useVehicleLiveData()

  // Vehicles with a low-fuel reading are drawn as alarms on the map
  const alarmVehicleIds = useMemo(
    () => new Set(vehicles.filter((v) => isLowFuel(v)).map((v) => v.id)),
    [vehicles]
  )

  // Build vehicle points and route segments from location history
  const vehicleMeta = useMemo(() => {
    return new Map(vehicles.map((vehicle) => [vehicle.id, vehicle]))
  }, [vehicles])

  // Stable color assignment based on vehicle ID hash
  const getColorIndex = useCallback((vehicleId: string, totalVehicles: number) => {
    let hash = 0
    for (let i = 0; i < vehicleId.length; i++) {
      hash = ((hash << 5) - hash) + vehicleId.charCodeAt(i)
      hash = hash & hash
    }
    return Math.abs(hash) % totalVehicles
  }, [])

  // Optimized vehicle points computation with memoization
  const vehiclePoints = useMemo<VehicleDeckPoint[]>(() => {
    const points: VehicleDeckPoint[] = []
    const vehicleArray = Array.from(vehicleMeta.values())
    const processedVehicles = new Set<string>()

    // First, process vehicles with location history
    Object.entries(locationHistory).forEach(([vehicleId, history]) => {
      if (!history?.length) return
      const latest = history[0]

      if (
        typeof latest.longitude !== 'number' ||
        typeof latest.latitude !== 'number' ||
        Number.isNaN(latest.longitude) ||
        Number.isNaN(latest.latitude)
      ) {
        return
      }

      const vehicle = vehicleMeta.get(vehicleId)
      if (!vehicle) return
      
      processedVehicles.add(vehicleId)
      const status = getVehicleStatus(vehicle)
      points.push({
        vehicleId,
        plateNumber: vehicle?.plateNumber ?? vehicleId,
        position: [latest.longitude, latest.latitude],
        heading: latest.heading ?? 0,
        speed: latest.speed ?? 0,
        recordedAt: latest.recordedAt,
        colorIndex: getColorIndex(vehicleId, vehicleArray.length || 1),
        status: status.status
      })
    })

    // Then, add vehicles with lastLocation but no history
    vehicleArray.forEach((vehicle) => {
      if (processedVehicles.has(vehicle.id)) return
      if (!vehicle.lastLocation) return

      const loc = vehicle.lastLocation
      if (
        typeof loc.longitude !== 'number' ||
        typeof loc.latitude !== 'number' ||
        Number.isNaN(loc.longitude) ||
        Number.isNaN(loc.latitude)
      ) {
        return
      }

      const status = getVehicleStatus(vehicle)
      points.push({
        vehicleId: vehicle.id,
        plateNumber: vehicle.plateNumber,
        position: [loc.longitude, loc.latitude],
        heading: loc.heading ?? 0,
        speed: loc.speed ?? 0,
        recordedAt: loc.recordedAt,
        colorIndex: getColorIndex(vehicle.id, vehicleArray.length || 1),
        status: status.status
      })
    })

    return points
  }, [locationHistory, vehicleMeta, getColorIndex, getVehicleStatus])

  // Build route segments with proper validation and sorting
  const rawRouteSegments = useMemo<VehicleRouteSegment[]>(() => {
    const routes: VehicleRouteSegment[] = []
    const vehicleArray = Array.from(vehicleMeta.values())

    Object.entries(locationHistory).forEach(([vehicleId, history]) => {
      if (!history || history.length < 2) return
      if (!vehicleMeta.has(vehicleId)) return

      // Sort by timestamp and filter invalid coordinates
      const sortedHistory = history
        .slice()
        .sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime())

      const path = sortedHistory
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

      if (path.length < 2) return

      const vehicle = vehicleMeta.get(vehicleId)
      routes.push({
        vehicleId,
        plateNumber: vehicle?.plateNumber ?? vehicleId,
        path,
        colorIndex: getColorIndex(vehicleId, vehicleArray.length || 1),
        timestamps: sortedHistory.map((loc) => loc.recordedAt),
        startTime: sortedHistory[0].recordedAt,
        endTime: sortedHistory[sortedHistory.length - 1].recordedAt
      })
    })

    return routes
  }, [locationHistory, vehicleMeta, getColorIndex])

  // Optimize routes to follow roads using Mapbox Directions API
  const { optimizedRoutes: routeSegments } = useOptimizedRoutes({
    routeSegments: rawRouteSegments,
    enabled: showRouteLayer,
    optimizationLevel: 'full' // Use Mapbox Directions API for road-following routes
  })

  // Map instance is passed up by VehicleMapContainer via onMapReady
  const [mapInstance, setMapInstance] = useState<mapboxgl.Map | null>(null)
  const mapInstanceRef = useRef<mapboxgl.Map | null>(null)
  const handleMapReady = useCallback((instance: mapboxgl.Map | null) => {
    mapInstanceRef.current = instance
    setMapInstance(instance)
  }, [])
  const getMapInstance = useCallback(() => mapInstanceRef.current, [])

  const {
    startPoint,
    endPoint,
    plannedRoute,
    isPlanning: isPlanningRoute,
    clearRoute,
    routeLayer: plannedRouteLayers
  } = useRoutePlanner({
    map: mapInstance,
    enabled: routePlannerEnabled,
    onRoutePlanned: (route) => {
      // Fit map to route bounds
      const instance = getMapInstance()
      if (instance && route.geometry.coordinates.length > 0) {
        const bounds = new mapboxgl.LngLatBounds()
        route.geometry.coordinates.forEach(coord => bounds.extend(coord))
        instance.fitBounds(bounds, { padding: 50, duration: 1000 })
      }
    },
    onClear: () => {
      // Route cleared
    }
  })

  // Handle vehicle icon click - navigate to detail page
  const handleVehicleLayerPick = useCallback(
    (point: VehicleDeckPoint) => {
      const vehicle = vehicleMeta.get(point.vehicleId)
      if (vehicle) {
        navigate(`/vehicles/${vehicle.id}`)
      }
    },
    [vehicleMeta, navigate]
  )

  // Handle vehicle hover for tooltip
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
        } else {
          setHoverPosition({
            x: event.x || 0,
            y: event.y || 0
          })
        }
      } else {
        setHoveredVehicle(null)
      }
    },
    []
  )

  // Fit bounds to show all vehicles
  const handleFitBounds = useCallback(() => {
    const instance = getMapInstance()
    if (!instance || vehiclePoints.length === 0) return
    fitBoundsToVehicles(instance, vehiclePoints)
  }, [vehiclePoints, getMapInstance])

  // Handle vehicle selection from list
  const handleVehicleSelect = useCallback(
    (vehicle: typeof vehicles[0]) => {
      setSelectedVehicle(vehicle)
      const latest = locationHistory[vehicle.id]?.[0] ?? vehicle.lastLocation
      const instance = getMapInstance()
      if (instance && latest) {
        instance.flyTo({
          center: [latest.longitude, latest.latitude],
          zoom: Math.max(instance.getZoom(), 14),
          duration: 1000
        })
      }
    },
    [locationHistory, setSelectedVehicle, getMapInstance]
  )

  const handleVehicleDeselect = useCallback(() => {
    setSelectedVehicle(null)
  }, [setSelectedVehicle])

  // Check if server is not running
  const isServerError = error?.message?.includes('Sunucuya bağlanılamıyor') || 
                        error?.message?.includes('ECONNREFUSED') ||
                        (error && !(error as any)?.response)

  if (isLoading) {
    return <PageLoading message="Araç verileri yükleniyor..." />
  }

  if (error) {
    return (
      <div className="mx-auto max-w-xl py-10">
        <Coupon
          title={isServerError ? 'Sunucuya Bağlanılamıyor' : 'Veriler Yüklenemedi'}
          aside={<Stamp tone="red">Hata</Stamp>}
        >
          <div className="space-y-4 px-4 py-4">
            <p className="text-[15px] text-stock-700">
              {isServerError
                ? 'Sunucu çalışmıyor gibi görünüyor. Lütfen backend sunucusunun çalıştığından emin olun.'
                : 'Araç verileri alınamadı. Lütfen tekrar deneyin.'}
            </p>
            {isServerError && (
              <div className="border-t border-dashed border-navy-900 pt-3 text-[15px]">
                <p className="label-caps mb-1.5">Çözüm önerileri</p>
                <ul className="list-disc space-y-1 pl-5 text-stock-700">
                  <li>
                    Backend sunucusunu başlatın: <code className="bg-stock-100 px-1">npm run dev</code> (backend klasöründe)
                  </li>
                  <li>Sunucunun doğru portta çalıştığını kontrol edin</li>
                  <li>API URL&apos;sinin doğru yapılandırıldığından emin olun</li>
                </ul>
              </div>
            )}
            <button onClick={() => window.location.reload()} className="btn-primary">
              Sayfayı Yenile
            </button>
          </div>
        </Coupon>
      </div>
    )
  }

  const selectedStatus = selectedVehicle ? STATUS_STAMP[getVehicleStatus(selectedVehicle).status] : null
  const selectedFuel = fuelReading(selectedVehicle)

  return (
    <div className="space-y-5">
      {!isOnline && (
        <div className="coupon flex flex-wrap items-center justify-between gap-3 px-4 py-3" role="status">
          <p className="text-[15px]">
            <span className="label-caps mr-2">İnternet bağlantısı yok</span>
            <span className="text-stock-700">Canlı takip devre dışı</span>
          </p>
          <ConnectionStatus status="offline" showText={false} />
        </div>
      )}

      <PageHeader
        title="Araç Takibi"
        meta="Araç konumları ve telemetri verilerini canlı izleyin"
        actions={
          <>
            <ConnectionStatus status={isOnline ? 'online' : 'offline'} className="mr-1" />
            {canViewAll && (
              <button className="btn-secondary" disabled={!isOnline}>
                <Filter className="h-4 w-4" aria-hidden="true" />
                Filtrele
              </button>
            )}
            <button
              className="btn-secondary"
              onClick={() => window.location.reload()}
              disabled={!isOnline}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Yenile
            </button>
          </>
        }
      />

      <VehicleSummaryHeader
        vehicles={vehicles}
        getVehicleStatus={getVehicleStatus}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-1 min-w-0">
          <VehicleListPanel
            vehicles={vehicles}
            selectedVehicle={selectedVehicle}
            onVehicleSelect={handleVehicleSelect}
            onVehicleDeselect={handleVehicleDeselect}
            getVehicleStatus={getVehicleStatus}
            getFuelLevel={getFuelLevel}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
          />
        </div>

        <Coupon
          title="Harita Görünümü"
          aside={
            <span className="hidden items-center gap-3 text-xs sm:flex" aria-hidden="true">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 bg-navy-900" /> Araç
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 bg-stamp-500" /> Alarm
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 border-2 border-carbon-700" /> Seçili
              </span>
            </span>
          }
          className="lg:col-span-2"
        >
          <div className="flex flex-wrap items-center gap-2 border-b border-dashed border-navy-900 px-4 py-2.5">
            <button
              onClick={() => {
                const instance = getMapInstance()
                if (instance) {
                  instance.flyTo({
                    center: mapCenter,
                    zoom: 13,
                    duration: 1500
                  })
                }
              }}
              className="btn-ghost btn-sm max-sm:h-11"
              title="Oltu'ya dön"
            >
              <MapPin className="h-4 w-4" aria-hidden="true" />
              Oltu&apos;ya Dön
            </button>
            {canViewAll && (
              <>
                <button
                  onClick={() => setRoutePlannerEnabled(!routePlannerEnabled)}
                  aria-pressed={routePlannerEnabled}
                  className={clsx(
                    'btn-sm max-sm:h-11',
                    routePlannerEnabled ? 'btn-secondary bg-navy-900 text-white' : 'btn-ghost'
                  )}
                  title="Rota planlayıcıyı aç/kapat"
                >
                  <Navigation className="h-4 w-4" aria-hidden="true" />
                  Rota Planla
                </button>
                <button
                  onClick={handleFitBounds}
                  className="btn-ghost btn-sm max-sm:h-11"
                  title="Tüm araçları göster"
                  disabled={vehiclePoints.length === 0}
                >
                  <Maximize2 className="h-4 w-4" aria-hidden="true" />
                  Tümünü Göster
                </button>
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
              </>
            )}
          </div>

          <div className="relative" ref={mapContainerRef}>
            <VehicleMapContainer
              vehiclePoints={vehiclePoints}
              routeSegments={routeSegments}
              showVehicleLayer={showVehicleLayer}
              showRouteLayer={showRouteLayer}
              showTripsLayer={showTripsLayer}
              showRoadNetwork={showRoadNetwork}
              plannedRouteLayers={plannedRouteLayers}
              selectedVehicleId={selectedVehicle?.id ?? null}
              onVehicleClick={handleVehicleLayerPick}
              onVehicleHover={handleVehicleHover}
              hoveredVehicle={hoveredVehicle}
              hoverPosition={hoverPosition}
              center={mapCenter}
              zoom={mapZoom}
              className="h-80 sm:h-[28rem]"
              onMapReady={handleMapReady}
              alarmVehicleIds={alarmVehicleIds}
            />

            {/* Route Planner UI */}
            {routePlannerEnabled && (
              <div className="absolute right-3 top-3 z-10 max-w-xs">
                <RoutePlannerUI
                  startPoint={startPoint}
                  endPoint={endPoint}
                  plannedRoute={plannedRoute}
                  isPlanning={isPlanningRoute}
                  onClear={clearRoute}
                />
              </div>
            )}
          </div>
        </Coupon>
      </div>

      {selectedVehicle && selectedStatus && (
        <Coupon
          title={
            <h2 className="flex flex-wrap items-baseline gap-x-2">
              Araç Detayları
              <span className="figure text-lg normal-case tracking-normal">{selectedVehicle.plateNumber}</span>
            </h2>
          }
          aside={
            <>
              <button
                onClick={() => navigate(`/vehicles/${selectedVehicle.id}`)}
                className="btn-primary btn-sm max-sm:h-11"
              >
                Detaylı Görünüm
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                onClick={handleVehicleDeselect}
                className="inline-flex h-11 w-11 items-center justify-center text-navy-700 hover:bg-navy-50 hover:text-navy-900 sm:h-8 sm:w-8"
                aria-label="Seçimi kapat"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </>
          }
        >
          <div className="grid grid-cols-1 md:grid-cols-3">
            <section className="px-4 py-4">
              <h3 className="label-caps mb-3">Araç Bilgileri</h3>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                <Field label="Plaka">
                  <span className="figure text-lg">{selectedVehicle.plateNumber}</span>
                </Field>
                <Field label="Tip">{vehicleTypeLabel(selectedVehicle.type)}</Field>
                <Field label="Model">{selectedVehicle.model || '-'}</Field>
                <Field label="Operatör">{operatorName(selectedVehicle) ?? 'Atanmadı'}</Field>
              </dl>
            </section>

            <section className="border-t border-dashed border-navy-900 px-4 py-4 md:border-l md:border-t-0">
              <h3 className="label-caps mb-3">Konum Bilgileri</h3>
              {selectedVehicle.lastLocation ? (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                  <Field label="Hız">
                    <span className="figure text-lg">{speedOf(selectedVehicle.lastLocation.speed)}</span> km/sa
                  </Field>
                  <Field label="Son Güncelleme">
                    <span className="figure">
                      {new Date(selectedVehicle.lastLocation.recordedAt).toLocaleString('tr-TR')}
                    </span>
                  </Field>
                  <Field label="Koordinat" className="col-span-2">
                    <span className="figure text-sm">
                      {selectedVehicle.lastLocation.latitude?.toFixed(6)},{' '}
                      {selectedVehicle.lastLocation.longitude?.toFixed(6)}
                    </span>
                  </Field>
                </dl>
              ) : (
                <p className="text-[15px] text-stock-600">Konum bilgisi bulunamadı</p>
              )}
            </section>

            <section className="border-t border-dashed border-navy-900 px-4 py-4 md:border-l md:border-t-0">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="label-caps">Telemetri</h3>
                <Stamp tone={selectedStatus.tone}>{selectedStatus.label}</Stamp>
              </div>
              {selectedVehicle.lastTelemetry ? (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                  <Field label="Yakıt Seviyesi" className="col-span-2">
                    <span className="flex items-center gap-3">
                      <span className={clsx('figure text-lg', isLowFuel(selectedVehicle) && 'text-stamp-600')}>
                        {selectedFuel === null ? '—' : `%${selectedFuel}`}
                      </span>
                      <FuelBar level={selectedFuel} className="max-w-[12rem]" />
                      {isLowFuel(selectedVehicle) && <Stamp tone="red">Yakıt düşük</Stamp>}
                    </span>
                  </Field>
                  {selectedVehicle.lastTelemetry.speed !== undefined && (
                    <Field label="Hız">
                      <span className="figure text-lg">{Math.round(selectedVehicle.lastTelemetry.speed)}</span> km/sa
                    </Field>
                  )}
                </dl>
              ) : (
                <p className="text-[15px] text-stock-600">Telemetri verisi bulunamadı</p>
              )}
            </section>
          </div>
        </Coupon>
      )}
    </div>
  )
}

export default function VehiclesPage() {
  return (
    <ErrorBoundary>
      <RoleGuard requiredRole={ROUTE_ROLES.vehicles}>
        <VehiclesPageContent />
      </RoleGuard>
    </ErrorBoundary>
  )
}
