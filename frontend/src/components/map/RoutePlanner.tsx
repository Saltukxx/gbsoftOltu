import { useState, useCallback, useEffect, useRef } from 'react'
import { X, Navigation, Route as RouteIcon } from 'lucide-react'
import mapboxgl from 'mapbox-gl'
import { planRoute, formatDistance, formatDuration, type RoutePlan } from '@/utils/routePlanning'
import { PathLayer } from '@deck.gl/layers'

interface RoutePlannerProps {
  map: mapboxgl.Map | null
  enabled: boolean
  onRoutePlanned?: (route: RoutePlan) => void
  onClear?: () => void
}

/**
 * RoutePlanner - Component for planning routes between two points
 * Allows users to click on map to set start/end points and get optimal routes
 */
export function useRoutePlanner({
  map,
  enabled,
  onRoutePlanned,
  onClear
}: RoutePlannerProps) {
  const [startPoint, setStartPoint] = useState<[number, number] | null>(null)
  const [endPoint, setEndPoint] = useState<[number, number] | null>(null)
  const [plannedRoute, setPlannedRoute] = useState<RoutePlan | null>(null)
  const [isPlanning, setIsPlanning] = useState(false)
  const markersRef = useRef<mapboxgl.Marker[]>([])

  // Handle map click to set waypoints
  useEffect(() => {
    if (!map || !enabled) {
      // Cleanup markers
      markersRef.current.forEach(marker => marker.remove())
      markersRef.current = []
      return
    }

    const handleMapClick = (e: mapboxgl.MapMouseEvent) => {
      const { lng, lat } = e.lngLat
      const position: [number, number] = [lng, lat]

      if (!startPoint) {
        // Set start point
        setStartPoint(position)
        addMarker(map, position, 'start', 'Başlangıç')
      } else if (!endPoint) {
        // Set end point
        setEndPoint(position)
        addMarker(map, position, 'end', 'Bitiş')
      } else {
        // Reset and set new start point
        clearMarkers()
        setStartPoint(position)
        setEndPoint(null)
        setPlannedRoute(null)
        onClear?.()
        addMarker(map, position, 'start', 'Başlangıç')
      }
    }

    map.on('click', handleMapClick)

    return () => {
      map.off('click', handleMapClick)
      clearMarkers()
    }
  }, [map, enabled, startPoint, endPoint, onClear])

  // Plan route when both points are set
  useEffect(() => {
    if (!startPoint || !endPoint || !enabled) return

    const calculateRoute = async () => {
      setIsPlanning(true)
      try {
        const route = await planRoute(startPoint, endPoint, {
          profile: 'driving',
          steps: true
        })
        
        if (route) {
          setPlannedRoute(route)
          onRoutePlanned?.(route)
        }
      } catch (error) {
        console.error('Failed to plan route:', error)
      } finally {
        setIsPlanning(false)
      }
    }

    calculateRoute()
  }, [startPoint, endPoint, enabled, onRoutePlanned])

  const addMarker = (
    mapInstance: mapboxgl.Map,
    position: [number, number],
    type: 'start' | 'end',
    label: string
  ) => {
    const el = document.createElement('div')
    el.className = 'route-marker'
    // Navy start pin, carbon end pin: condensed caps letter on a square plate
    el.style.width = '28px'
    el.style.height = '28px'
    el.style.borderRadius = '2px'
    el.style.backgroundColor = type === 'start' ? '#0E1C40' : '#4B2E83'
    el.style.border = '2px solid #FFFFFF'
    el.style.boxShadow = '0 2px 6px rgba(14, 28, 64, 0.35)'
    el.style.cursor = 'pointer'
    el.style.display = 'flex'
    el.style.alignItems = 'center'
    el.style.justifyContent = 'center'
    el.style.color = '#FFFFFF'
    el.style.font = '700 13px "Sofia Sans Condensed Variable", "Sofia Sans Condensed", system-ui, sans-serif'
    el.textContent = type === 'start' ? '1' : '2'
    el.title = label

    const marker = new mapboxgl.Marker(el)
      .setLngLat(position)
      .addTo(mapInstance)

    markersRef.current.push(marker)
  }

  const clearMarkers = () => {
    markersRef.current.forEach(marker => marker.remove())
    markersRef.current = []
  }

  const clearRoute = useCallback(() => {
    clearMarkers()
    setStartPoint(null)
    setEndPoint(null)
    setPlannedRoute(null)
    onClear?.()
  }, [onClear])

  // Generate Deck.gl layer for planned route
  const routeLayer = plannedRoute
    ? new PathLayer({
        id: 'planned-route',
        data: [
          {
            path: plannedRoute.geometry.coordinates,
            color: [75, 46, 131, 230] // carbon-700: planned/optimized route
          }
        ],
        getPath: (d: any) => d.path,
        getColor: (d: any) => d.color,
        widthMinPixels: 4,
        widthMaxPixels: 8,
        pickable: false
      })
    : null

  return {
    startPoint,
    endPoint,
    plannedRoute,
    isPlanning,
    clearRoute,
    routeLayer: routeLayer ? [routeLayer] : []
  }
}

/**
 * RoutePlanner UI Component
 */
interface RoutePlannerUIProps {
  startPoint: [number, number] | null
  endPoint: [number, number] | null
  plannedRoute: RoutePlan | null
  isPlanning: boolean
  onClear: () => void
  className?: string
}

export function RoutePlannerUI({
  startPoint,
  endPoint,
  plannedRoute,
  isPlanning,
  onClear,
  className = ''
}: RoutePlannerUIProps) {
  if (!startPoint && !endPoint) {
    return (
      <div className={`coupon px-3 py-2.5 shadow-md ${className}`} role="status">
        <p className="flex items-center gap-2 text-sm text-navy-900">
          <Navigation className="h-4 w-4 shrink-0" aria-hidden="true" />
          Haritaya tıklayarak başlangıç noktası seçin
        </p>
      </div>
    )
  }

  return (
    <div className={`coupon shadow-md ${className}`}>
      <div className="coupon-head py-2">
        <h3 className="flex items-center gap-2">
          <RouteIcon className="h-4 w-4" aria-hidden="true" />
          Rota Planlama
        </h3>
        <button
          onClick={onClear}
          className="inline-flex h-8 w-8 items-center justify-center text-navy-700 hover:bg-navy-50 hover:text-navy-900"
          title="Temizle"
          aria-label="Planlanan rotayı temizle"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-2 px-3 py-2.5 text-sm">
        {startPoint && (
          <div className="flex items-center gap-2">
            <span className="h-3 w-3 bg-navy-900" aria-hidden="true" />
            <span className="label-caps text-xs">Başlangıç</span>
            <span className="figure text-xs">
              {startPoint[1].toFixed(6)}, {startPoint[0].toFixed(6)}
            </span>
          </div>
        )}

        {endPoint && (
          <div className="flex items-center gap-2">
            <span className="h-3 w-3 bg-carbon-700" aria-hidden="true" />
            <span className="label-caps text-xs">Bitiş</span>
            <span className="figure text-xs">
              {endPoint[1].toFixed(6)}, {endPoint[0].toFixed(6)}
            </span>
          </div>
        )}

        {isPlanning && (
          <p className="text-xs text-navy-700" role="status">Rota hesaplanıyor...</p>
        )}

        {plannedRoute && !isPlanning && (
          <dl className="space-y-1 border-t border-dashed border-navy-900 pt-2">
            <div className="flex justify-between">
              <dt className="text-stock-600">Mesafe</dt>
              <dd className="figure">{formatDistance(plannedRoute.distance)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-stock-600">Süre</dt>
              <dd className="figure">{formatDuration(plannedRoute.duration)}</dd>
            </div>
            {plannedRoute.steps.length > 0 && (
              <div className="flex justify-between">
                <dt className="text-stock-600">Adım</dt>
                <dd className="figure">{plannedRoute.steps.length}</dd>
              </div>
            )}
          </dl>
        )}
      </div>
    </div>
  )
}
