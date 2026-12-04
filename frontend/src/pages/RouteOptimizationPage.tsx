/**
 * Route Optimization Page
 * Allows users to optimize vehicle routes using various algorithms
 */

import { useState, useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import {
  MapPin,
  Trash2,
  Play,
  Settings,
  RotateCcw,
  History,
  Plus
} from 'lucide-react'
import clsx from 'clsx'
import { Coupon, EmptyLine, PageHeader, Stamp } from '@/components/ui/Coupon'
import { MapUnavailable, fuelTypeLabel, hasMapboxToken, vehicleTypeLabel } from '@/components/vehicles/fleetUi'
import { useRouteOptimization, RouteNode, OptimizationOptions } from '@/hooks/useRouteOptimization'
import { apiClient } from '@/services/api'
import { RouteHistoryPanel, RouteComparisonModal, algorithmLabel } from '@/components/routes/RouteHistoryPanel'
import { useToast } from '@/components/ui/Toast'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { RoleGuard } from '@/components/guards/RoleGuard'
import { ROUTE_ROLES } from '@/utils/roleAccess'

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN
const MAP_AVAILABLE = hasMapboxToken()

// Kupon ve Mühür map inks
const NAVY = '#0E1C40'
const CARBON = '#4B2E83'

const num1 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 })
const num0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 })
const km = (meters?: number) => (typeof meters === 'number' ? num1.format(meters / 1000) : null)
const minutes = (value?: number) => (typeof value === 'number' ? num0.format(value) : null)
const liters = (value?: number) => (typeof value === 'number' ? num1.format(value) : null)
// Oltu, Erzurum [lng, lat]
const OLTU_CENTER: [number, number] = [41.987, 40.540]

/** Backend stores optimizedPath as [{lat,lng,...}] (C5); Mapbox needs [lng, lat] */
const toLngLatPath = (path: any[]): Array<[number, number]> =>
  path
    .map((point): [number, number] | null => {
      if (Array.isArray(point) && point.length >= 2) return [Number(point[0]), Number(point[1])]
      if (point && typeof point === 'object') {
        const lng = point.lng ?? point.longitude ?? point.position?.[0]
        const lat = point.lat ?? point.latitude ?? point.position?.[1]
        if (typeof lng === 'number' && typeof lat === 'number') return [lng, lat]
      }
      return null
    })
    .filter((point): point is [number, number] => point !== null)

interface Vehicle {
  id: string
  plateNumber: string
  type: string
  fuelType: string
  fuelCapacity: number
  model: string
}

function RouteOptimizationPageContent() {
  const toast = useToast()
  const mapContainer = useRef<HTMLDivElement>(null)
  const map = useRef<mapboxgl.Map | null>(null)
  const markersRef = useRef<mapboxgl.Marker[]>([])

  const [selectedVehicleId, setSelectedVehicleId] = useState<string>('')
  const [nodes, setNodes] = useState<RouteNode[]>([])
  const [startPosition, setStartPosition] = useState<[number, number] | null>(null)
  const [isAddingWaypoints, setIsAddingWaypoints] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [viewMode, setViewMode] = useState<'create' | 'history'>('create')
  const [comparisonRoutes, setComparisonRoutes] = useState<any[]>([])
  const [showComparisonModal, setShowComparisonModal] = useState(false)
  const [options, setOptions] = useState<OptimizationOptions>({
    algorithm: 'hybrid',
    priorityWeight: 0.3,
    fuelOptimization: true,
    timeLimitMs: 15000,
    maxIterations: 1000,
  })

  const {
    optimizedRoute,
    isOptimizing,
    error,
    optimizeRoute,
    clearOptimization,
  } = useRouteOptimization({
    vehicleId: selectedVehicleId,
    saveToDatabase: true,
  })

  // Initialize map
  useEffect(() => {
    if (!mapContainer.current || map.current || !MAP_AVAILABLE) return

    mapboxgl.accessToken = MAPBOX_TOKEN

    map.current = new mapboxgl.Map({
      container: mapContainer.current,
      style: 'mapbox://styles/mapbox/streets-v12',
      center: OLTU_CENTER,
      zoom: 12,
    })

    map.current.addControl(new mapboxgl.NavigationControl(), 'top-right')
    map.current.addControl(new mapboxgl.FullscreenControl(), 'top-right')

    return () => {
      map.current?.remove()
      map.current = null
    }
  }, [])

  // Fetch vehicles (same endpoint / cache entry as the fleet page)
  const { data: vehiclesResponse } = useQuery({
    queryKey: ['vehicles'],
    queryFn: () => apiClient.get<{ success: boolean; data: Vehicle[] }>('/api/vehicles'),
    staleTime: 30000,
    meta: { errorTitle: 'Araçlar alınamadı' },
  })
  const vehicles: Vehicle[] = vehiclesResponse?.data ?? []

  useEffect(() => {
    if (!selectedVehicleId && vehicles.length > 0) {
      setSelectedVehicleId(vehicles[0].id)
    }
  }, [vehicles, selectedVehicleId])

  // Handle map clicks for adding waypoints
  useEffect(() => {
    if (!map.current || !isAddingWaypoints) return

    const handleClick = (e: mapboxgl.MapMouseEvent) => {
      const { lng, lat } = e.lngLat

      if (!startPosition) {
        // Set start position
        setStartPosition([lng, lat])
        addMarker([lng, lat], 'start', 'Başlangıç Noktası', NAVY)
      } else {
        // Add waypoint
        const newNode: RouteNode = {
          id: `node-${nodes.length + 1}`,
          position: [lng, lat],
          priority: 50,
          metadata: {},
        }
        setNodes((prev) => [...prev, newNode])
        addMarker([lng, lat], 'waypoint', `Durak ${nodes.length + 1}`, NAVY, String(nodes.length + 1))
      }
    }

    map.current.on('click', handleClick)

    return () => {
      map.current?.off('click', handleClick)
    }
  }, [isAddingWaypoints, startPosition, nodes.length])

  // Add marker to map
  const addMarker = (
    position: [number, number],
    type: 'start' | 'waypoint' | 'optimized',
    label: string,
    color: string,
    text?: string
  ) => {
    if (!map.current) return

    const el = document.createElement('div')
    el.className = 'custom-marker'
    el.style.backgroundColor = color
    el.style.width = '28px'
    el.style.height = '28px'
    el.style.borderRadius = '2px'
    el.style.border = '2px solid #FFFFFF'
    el.style.boxShadow = '0 2px 6px rgba(14, 28, 64, 0.35)'
    el.style.cursor = 'pointer'
    el.style.display = 'flex'
    el.style.alignItems = 'center'
    el.style.justifyContent = 'center'
    el.style.color = '#FFFFFF'
    el.style.font = '700 13px "Sofia Sans Condensed Variable", "Sofia Sans Condensed", system-ui, sans-serif'
    el.textContent = type === 'start' ? 'B' : (text ?? '')

    const marker = new mapboxgl.Marker(el)
      .setLngLat(position)
      .setPopup(new mapboxgl.Popup().setHTML(`<strong>${label}</strong>`))
      .addTo(map.current)

    markersRef.current.push(marker)
  }

  // Clear all markers
  const clearMarkers = () => {
    markersRef.current.forEach((marker) => marker.remove())
    markersRef.current = []
  }

  // Remove drawn route lines (optimized and original order)
  const removeRouteLayers = () => {
    for (const id of ['route', 'route-original']) {
      if (map.current?.getLayer(id)) map.current.removeLayer(id)
      if (map.current?.getSource(id)) map.current.removeSource(id)
    }
  }

  // Clear route and waypoints
  const handleClearRoute = () => {
    setNodes([])
    setStartPosition(null)
    clearMarkers()
    clearOptimization()
    removeRouteLayers()
  }

  // Handle optimization
  const handleOptimize = async () => {
    if (!selectedVehicleId) {
      toast.warning('Araç seçilmedi', 'Lütfen bir araç seçin')
      return
    }

    if (!startPosition || nodes.length === 0) {
      toast.warning('Eksik rota noktaları', 'Lütfen bir başlangıç noktası ve en az bir durak ekleyin')
      return
    }

    const result = await optimizeRoute(nodes, startPosition, options)

    if (result) {
      // Draw optimized route on map
      drawOptimizedRoute(result.sequence)
      toast.success('Rota optimize edildi')
    } else {
      toast.error('Rota optimize edilemedi', 'Lütfen tekrar deneyin')
    }
  }

  // Handle route selection from history
  const handleHistoryRouteSelect = (route: any) => {
    const path = Array.isArray(route?.optimizedPath) ? toLngLatPath(route.optimizedPath) : []
    if (path.length === 0) {
      toast.warning('Rota gösterilemiyor', 'Bu kayıtta rota bilgisi bulunamadı')
      return
    }

    // Switch to create mode to show the route
    setViewMode('create')
    setShowComparisonModal(false)

    // Draw the historical route
    drawHistoricalRoute(path)
  }

  // Handle comparison
  const handleCompare = (routes: any[]) => {
    setComparisonRoutes(routes)
    setShowComparisonModal(true)
  }

  // Draw historical route
  const drawHistoricalRoute = (path: Array<[number, number]>) => {
    if (!map.current || path.length === 0) return

    // Clear existing
    handleClearRoute()

    // Draw route
    removeRouteLayers()

    map.current.addSource('route', {
      type: 'geojson',
      data: {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: path,
        },
      },
    })

    map.current.addLayer({
      id: 'route',
      type: 'line',
      source: 'route',
      layout: {
        'line-join': 'round',
        'line-cap': 'round',
      },
      // History: navy dashed
      paint: {
        'line-color': NAVY,
        'line-width': 3,
        'line-opacity': 0.85,
        'line-dasharray': [2, 1.5],
      },
    })

    // Add markers
    path.forEach((coord, index) => {
      addMarker(
        coord,
        index === 0 ? 'start' : 'optimized',
        index === 0 ? 'Başlangıç' : `Durak ${index}`,
        NAVY,
        String(index)
      )
    })

    // Fit map to route
    const bounds = new mapboxgl.LngLatBounds()
    path.forEach((coord) => bounds.extend(coord))
    map.current.fitBounds(bounds, { padding: 50 })
  }

  // Draw optimized route
  const drawOptimizedRoute = (sequence: RouteNode[]) => {
    if (!map.current) return

    // Clear existing route
    removeRouteLayers()

    // Original click order: navy dashed, under the optimized path
    const originalCoordinates = startPosition
      ? [startPosition, ...nodes.map((node) => node.position)]
      : nodes.map((node) => node.position)
    map.current.addSource('route-original', {
      type: 'geojson',
      data: {
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: originalCoordinates },
      },
    })
    map.current.addLayer({
      id: 'route-original',
      type: 'line',
      source: 'route-original',
      layout: { 'line-join': 'round', 'line-cap': 'butt' },
      paint: {
        'line-color': NAVY,
        'line-width': 2.5,
        'line-opacity': 0.7,
        'line-dasharray': [2, 1.5],
      },
    })

    // Create line coordinates from sequence
    const coordinates = startPosition
      ? [startPosition, ...sequence.map((node) => node.position)]
      : sequence.map((node) => node.position)

    // Add route layer
    map.current.addSource('route', {
      type: 'geojson',
      data: {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates,
        },
      },
    })

    map.current.addLayer({
      id: 'route',
      type: 'line',
      source: 'route',
      layout: {
        'line-join': 'round',
        'line-cap': 'round',
      },
      // Optimized: carbon purple, solid
      paint: {
        'line-color': CARBON,
        'line-width': 4,
        'line-opacity': 0.9,
      },
    })

    // Fit map to show entire route
    const bounds = new mapboxgl.LngLatBounds()
    coordinates.forEach((coord) => bounds.extend(coord as [number, number]))
    map.current.fitBounds(bounds, { padding: 50 })

    // Update markers with optimized order
    clearMarkers()
    if (startPosition) {
      addMarker(startPosition, 'start', 'Başlangıç', NAVY)
    }
    sequence.forEach((node, index) => {
      addMarker(node.position, 'optimized', `Durak ${index + 1}`, CARBON, String(index + 1))
    })
  }

  const selectedVehicle = vehicles.find((v) => v.id === selectedVehicleId)
  const savings = optimizedRoute?.savings

  const resultRows = optimizedRoute
    ? [
        {
          key: 'distance',
          label: 'Mesafe',
          unit: 'km',
          before: km(savings?.distance.original),
          after: km(optimizedRoute.totalDistance),
          saved: km(savings?.distance.saved),
          percent: savings?.distance.savedPercent,
        },
        {
          key: 'time',
          label: 'Süre',
          unit: 'dk',
          before: minutes(savings?.time.original),
          after: minutes(optimizedRoute.totalTime),
          saved: minutes(savings?.time.saved),
          percent: savings?.time.savedPercent,
        },
        {
          key: 'fuel',
          label: 'Yakıt',
          unit: 'L',
          before: liters(savings?.fuel.original),
          after: liters(optimizedRoute.fuelCost),
          saved: liters(savings?.fuel.saved),
          percent: savings?.fuel.savedPercent,
        },
      ]
    : []
  const hasOriginal = resultRows.some((r) => r.before !== null)

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Rota Optimizasyonu"
        meta="Durakları haritada işaretleyin; sistem en kısa sırayı hesaplar ve önce/sonra değerlerini gösterir"
        actions={
          <>
            <button
              onClick={() => setShowSettings(!showSettings)}
              aria-pressed={showSettings}
              className={clsx('btn-secondary max-sm:h-11', showSettings && 'bg-navy-900 text-white')}
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
              Ayarlar
            </button>
            <button onClick={handleClearRoute} className="btn-ghost max-sm:h-11">
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Temizle
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[24rem_minmax(0,1fr)]">
        {/* Left Panel - Controls */}
        <section className="coupon flex min-w-0 flex-col lg:max-h-[calc(100vh-10rem)]">
          {/* Tab Switcher */}
          <div role="tablist" aria-label="Rota paneli" className="flex border-b border-navy-900">
            {([
              { mode: 'create' as const, label: 'Yeni Rota Oluştur', icon: Plus },
              { mode: 'history' as const, label: 'Rota Geçmişi', icon: History },
            ]).map(({ mode, label, icon: Icon }, i) => (
              <button
                key={mode}
                role="tab"
                aria-selected={viewMode === mode}
                onClick={() => setViewMode(mode)}
                className={clsx(
                  'flex h-12 flex-1 items-center justify-center gap-2 px-3 font-cond text-sm font-bold uppercase tracking-[0.06em] transition-colors',
                  i > 0 && 'border-l border-navy-900',
                  viewMode === mode ? 'bg-navy-900 text-white' : 'bg-coupon text-navy-900 hover:bg-navy-50'
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          {/* Route Creation Panel */}
          {viewMode === 'create' && (
            <div className="min-h-0 flex-1 overflow-y-auto">
              {/* Vehicle Selection */}
              <div className="px-4 py-4">
                <label htmlFor="route-vehicle" className="field-label">
                  Araç Seçimi
                </label>
                <select
                  id="route-vehicle"
                  value={selectedVehicleId}
                  onChange={(e) => setSelectedVehicleId(e.target.value)}
                  className="input h-11"
                >
                  <option value="">Araç seçin</option>
                  {vehicles.map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {vehicle.plateNumber} - {vehicle.model}
                    </option>
                  ))}
                </select>
                {selectedVehicle && (
                  <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
                    <div>
                      <dt className="field-label mb-0.5">Tip</dt>
                      <dd>{vehicleTypeLabel(selectedVehicle.type)}</dd>
                    </div>
                    <div>
                      <dt className="field-label mb-0.5">Yakıt</dt>
                      <dd>{fuelTypeLabel(selectedVehicle.fuelType)}</dd>
                    </div>
                    <div>
                      <dt className="field-label mb-0.5">Kapasite</dt>
                      <dd>
                        <span className="figure">{selectedVehicle.fuelCapacity}</span> L
                      </dd>
                    </div>
                  </dl>
                )}
              </div>

              {/* Waypoint Controls */}
              <div className="border-t border-dashed border-navy-900 px-4 py-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h2 className="field-label mb-0">Rota Noktaları</h2>
                  {(startPosition || nodes.length > 0) && (
                    <span className="text-sm text-stock-600">
                      <span className="figure text-base">{nodes.length}</span> durak
                    </span>
                  )}
                </div>
                <button
                  onClick={() => setIsAddingWaypoints(!isAddingWaypoints)}
                  aria-pressed={isAddingWaypoints}
                  disabled={!MAP_AVAILABLE}
                  className={clsx('btn-secondary h-11 w-full', isAddingWaypoints && 'bg-navy-900 text-white')}
                >
                  <MapPin className="h-4 w-4" aria-hidden="true" />
                  {isAddingWaypoints ? 'Haritaya Tıklayın' : 'Nokta Ekle'}
                </button>
                {!MAP_AVAILABLE && (
                  <p className="mt-2 text-sm text-stock-600">Nokta eklemek için harita gerekiyor.</p>
                )}

                {/* Waypoint List */}
                {(startPosition || nodes.length > 0) && (
                  <ul className="mt-3 border-t border-navy-900">
                    {startPosition && (
                      <li className="book-row flex min-h-11 items-center gap-3 py-1.5">
                        <span className="inline-flex h-6 w-6 items-center justify-center bg-navy-900 font-cond text-xs font-bold text-white">
                          B
                        </span>
                        <span className="text-[15px]">Başlangıç</span>
                      </li>
                    )}
                    {nodes.map((node, index) => (
                      <li key={node.id} className="book-row flex min-h-11 items-center justify-between gap-3 py-1">
                        <span className="flex items-center gap-3">
                          <span className="figure inline-flex h-6 w-6 items-center justify-center border border-navy-900 text-sm">
                            {index + 1}
                          </span>
                          <span className="text-[15px]">Durak {index + 1}</span>
                        </span>
                        <button
                          onClick={() => {
                            setNodes(nodes.filter((_, i) => i !== index))
                            // Remove marker would need tracking
                          }}
                          className="inline-flex h-11 w-11 items-center justify-center text-stamp-600 hover:bg-stamp-50"
                          aria-label={`Durak ${index + 1} sil`}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Settings Panel */}
              {showSettings && (
                <div className="space-y-4 border-t border-dashed border-navy-900 px-4 py-4">
                  <h2 className="label-caps">Optimizasyon Ayarları</h2>

                  <div>
                    <label htmlFor="route-algorithm" className="field-label">
                      Algoritma
                    </label>
                    <select
                      id="route-algorithm"
                      value={options.algorithm}
                      onChange={(e) =>
                        setOptions({
                          ...options,
                          algorithm: e.target.value as any,
                        })
                      }
                      className="input h-11"
                    >
                      <option value="nearest_neighbor">En Yakın Komşu (Hızlı)</option>
                      <option value="genetic">Genetik Algoritma</option>
                      <option value="ant_colony">Karınca Kolonisi</option>
                      <option value="hybrid">Hibrit (Önerilen)</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="route-priority" className="field-label flex items-center justify-between">
                      <span>Öncelik Ağırlığı</span>
                      <span className="figure text-sm normal-case">{options.priorityWeight}</span>
                    </label>
                    <input
                      id="route-priority"
                      type="range"
                      min="0"
                      max="1"
                      step="0.1"
                      value={options.priorityWeight}
                      onChange={(e) =>
                        setOptions({
                          ...options,
                          priorityWeight: parseFloat(e.target.value),
                        })
                      }
                      className="h-11 w-full accent-carbon-700"
                    />
                  </div>

                  <label htmlFor="fuelOptimization" className="flex min-h-11 items-center gap-3 text-[15px]">
                    <input
                      type="checkbox"
                      id="fuelOptimization"
                      checked={options.fuelOptimization}
                      onChange={(e) =>
                        setOptions({
                          ...options,
                          fuelOptimization: e.target.checked,
                        })
                      }
                      className="h-5 w-5 accent-carbon-700"
                    />
                    Yakıt Optimizasyonu
                  </label>
                </div>
              )}

              {/* Optimize Button */}
              <div className="space-y-3 border-t border-dashed border-navy-900 px-4 py-4">
                <button
                  onClick={handleOptimize}
                  disabled={isOptimizing || !startPosition || nodes.length === 0}
                  className="btn-primary btn-lg w-full"
                >
                  {isOptimizing ? (
                    <>
                      <span className="spinner h-4 w-4 border-white/40 border-t-white" aria-hidden="true" />
                      Optimize Ediliyor...
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" aria-hidden="true" />
                      Rotayı Optimize Et
                    </>
                  )}
                </button>
                {!startPosition && !isOptimizing && (
                  <p className="text-sm text-stock-600">Önce bir başlangıç noktası ve en az bir durak ekleyin.</p>
                )}

                {/* Error Display */}
                {error && (
                  <div role="alert" className="flex items-start gap-2 border border-stamp-500 px-3 py-2.5">
                    <Stamp tone="red">Hata</Stamp>
                    <p className="text-[15px] text-stamp-700">{error}</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Route History Panel */}
          {viewMode === 'history' && (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <RouteHistoryPanel
                vehicleId={selectedVehicleId}
                onRouteSelect={handleHistoryRouteSelect}
                onCompare={handleCompare}
              />
            </div>
          )}
        </section>

        <div className="min-w-0 space-y-5">
          {/* Map */}
          <Coupon
            title="Harita"
            aside={
              <span className="hidden items-center gap-3 text-xs sm:flex" aria-hidden="true">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-5 border-t-2 border-dashed border-navy-900" /> Önce / geçmiş
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-5 border-t-[3px] border-carbon-700" /> Optimize
                </span>
              </span>
            }
          >
            <div className="relative h-80 sm:h-[28rem] lg:h-[34rem]">
              <div ref={mapContainer} className="absolute inset-0" />
              {!MAP_AVAILABLE && (
                <div className="absolute inset-0">
                  <MapUnavailable reason="token" note="Durak eklemek için harita gerekir; rota geçmişi listesi çalışmaya devam ediyor." />
                </div>
              )}

              {/* Map Instructions Overlay */}
              {isAddingWaypoints && (
                <div
                  role="status"
                  className="absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-2 bg-navy-900 px-3 py-2 text-sm text-white shadow-md"
                >
                  <MapPin className="h-4 w-4" aria-hidden="true" />
                  {!startPosition
                    ? 'Başlangıç noktasını seçmek için haritaya tıklayın'
                    : 'Durak noktalarını eklemek için haritaya tıklayın'}
                </div>
              )}
            </div>
          </Coupon>

          {/* Results: before / after coupon pair */}
          {optimizedRoute ? (
            <section aria-label="Optimizasyon sonucu" className="coupon">
              <header className="coupon-head flex-wrap">
                <h2>Optimizasyon Tamamlandı!</h2>
                <div className="flex flex-wrap items-center gap-2 text-sm text-stock-600">
                  <span>
                    {algorithmLabel(optimizedRoute.algorithm)} ·{' '}
                    <span className="figure">{num0.format(optimizedRoute.optimizationTimeMs)}</span> ms
                  </span>
                  {optimizedRoute.optimizationId && <Stamp tone="navy">Geçmişe kaydedildi</Stamp>}
                </div>
              </header>

              <div className="grid grid-cols-1 sm:grid-cols-2">
                {(['before', 'after'] as const).map((side) => (
                  <div
                    key={side}
                    className={clsx(
                      'relative px-4 py-4 sm:px-5',
                      side === 'after' && 'border-t border-dashed border-navy-900 sm:border-l sm:border-t-0 sm:notched'
                    )}
                  >
                    <h3 className="label-caps flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className={clsx(
                          'w-5',
                          side === 'before' ? 'border-t-2 border-dashed border-navy-900' : 'border-t-[3px] border-carbon-700'
                        )}
                      />
                      {side === 'before' ? 'Önce · ekleme sırası' : 'Sonra · optimize sıra'}
                    </h3>
                    <dl className="mt-3 grid grid-cols-3 gap-3">
                      {resultRows.map((row) => {
                        const value = side === 'before' ? row.before : row.after
                        return (
                          <div key={row.key}>
                            <dt className="field-label mb-0.5">{row.label}</dt>
                            <dd className="text-sm text-stock-600">
                              <span
                                className={clsx(
                                  'figure leading-none',
                                  side === 'before' ? 'text-2xl text-navy-900' : 'text-3xl'
                                )}
                              >
                                {value ?? '—'}
                              </span>{' '}
                              {value !== null && row.unit}
                            </dd>
                          </div>
                        )
                      })}
                    </dl>
                    {side === 'before' && !hasOriginal && (
                      <p className="mt-3 text-sm text-stock-600">Sunucu önceki sıranın değerlerini döndürmedi.</p>
                    )}
                  </div>
                ))}
              </div>

              <div className="border-t border-navy-900 px-4 py-3.5 sm:px-5">
                <h3 className="label-caps mb-2">Tasarruf</h3>
                <dl className="grid grid-cols-3 gap-3">
                  {resultRows.map((row) => (
                    <div key={row.key}>
                      <dt className="field-label mb-0.5">{row.label}</dt>
                      <dd className="text-sm text-stock-600">
                        {row.saved !== null ? (
                          <>
                            <span className="figure text-2xl leading-none">{row.saved}</span> {row.unit}
                            {typeof row.percent === 'number' && (
                              <span className="ml-1.5 figure text-base">(%{num1.format(row.percent)})</span>
                            )}
                          </>
                        ) : (
                          '—'
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            </section>
          ) : (
            <Coupon title="Sonuç">
              <EmptyLine>
                Başlangıç noktası ve durakları ekleyip “Rotayı Optimize Et”e basın; önce ve sonra değerleri burada
                yan yana görünür.
              </EmptyLine>
            </Coupon>
          )}
        </div>
      </div>

      {/* Route Comparison Modal */}
      {showComparisonModal && (
        <RouteComparisonModal
          routes={comparisonRoutes}
          onClose={() => setShowComparisonModal(false)}
          onSelectRoute={handleHistoryRouteSelect}
        />
      )}
    </div>
  )
}

export default function RouteOptimizationPage() {
  return (
    <ErrorBoundary>
      <RoleGuard requiredRole={ROUTE_ROLES.routeOptimization}>
        <RouteOptimizationPageContent />
      </RoleGuard>
    </ErrorBoundary>
  )
}
