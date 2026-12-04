import { useRef, useMemo, useEffect, useState } from 'react'
import type { Map as MapboxMap } from 'mapbox-gl'
import { useMapboxWithDeck } from '@/hooks/useMapboxWithDeck'
import { useVehicleDeckLayers } from '@/hooks/useVehicleDeckLayers'
import { useVehicleIconAtlas } from '@/hooks/useVehicleIconAtlas'
import { useRoadNetworkLayer } from '@/components/map/RoadNetworkLayer'
import { VehicleTooltip } from '@/components/vehicles/VehicleTooltip'
import { LoadingSpinner } from '@/components/ui/LoadingStates'
import { MapUnavailable, hasMapboxToken } from '@/components/vehicles/fleetUi'
import type { VehicleDeckPoint, VehicleRouteSegment } from '@/types/vehicles'
import type { Layer } from '@deck.gl/core'

export interface VehicleMapContainerProps {
  vehiclePoints: VehicleDeckPoint[]
  routeSegments: VehicleRouteSegment[]
  showVehicleLayer: boolean
  showRouteLayer: boolean
  showTripsLayer: boolean
  showRoadNetwork?: boolean
  plannedRouteLayers?: Layer[] // Additional layers for planned routes
  selectedVehicleId: string | null
  onVehicleClick: (point: VehicleDeckPoint) => void
  onVehicleHover: (point: VehicleDeckPoint | null, event: any) => void
  hoveredVehicle: VehicleDeckPoint | null
  hoverPosition: { x: number; y: number }
  center?: [number, number]
  zoom?: number
  className?: string
  /** Called with the map instance once it is loaded (and with null on unmount) */
  onMapReady?: (map: MapboxMap | null) => void
  /** Vehicles carrying an alarm (low fuel…): drawn in stamp red */
  alarmVehicleIds?: ReadonlySet<string>
}

/**
 * VehicleMapContainer - Main map component for fleet overview
 * Handles map initialization, layer management, and interactions
 */
export function VehicleMapContainer({
  vehiclePoints,
  routeSegments,
  showVehicleLayer,
  showRouteLayer,
  showTripsLayer,
  showRoadNetwork = false,
  plannedRouteLayers = [],
  selectedVehicleId,
  onVehicleClick,
  onVehicleHover,
  hoveredVehicle,
  hoverPosition,
  center = [41.987, 40.540],
  zoom = 13,
  className = '',
  onMapReady,
  alarmVehicleIds
}: VehicleMapContainerProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null)
  const [isUpdatingLayers, setIsUpdatingLayers] = useState(false)
  const tokenMissing = !hasMapboxToken()
  const [mapFailed, setMapFailed] = useState(false)

  // Initialize map with Deck.gl overlay
  const { map, mapLoaded, updateLayers } = useMapboxWithDeck({
    containerRef: mapContainerRef,
    center,
    zoom,
    onError: () => setMapFailed(true)
  })

  // Add road network layer
  useRoadNetworkLayer({
    map: map.current,
    enabled: showRoadNetwork,
    style: 'all' // Show all roads
  })

  // Generate icon atlas
  const iconAtlas = useVehicleIconAtlas()

  // Ensure vehicle layer is shown when there are vehicles (unless explicitly disabled)
  const effectiveShowVehicleLayer = showVehicleLayer && vehiclePoints.length > 0

  // Build Deck.gl layers
  const deckLayers = useVehicleDeckLayers({
    vehiclePoints,
    routeSegments,
    iconAtlas,
    mapLoaded,
    showVehicleLayer: effectiveShowVehicleLayer,
    showRouteLayer,
    showTripsLayer,
    selectedVehicleId,
    onVehicleClick,
    onVehicleHover,
    alarmVehicleIds
  })

  // Combine vehicle layers with planned route layers
  const allLayers = useMemo(
    () => [...deckLayers, ...plannedRouteLayers],
    [deckLayers, plannedRouteLayers]
  )

  // Update layers when they change
  useEffect(() => {
    if (!mapLoaded) return

    setIsUpdatingLayers(true)
    updateLayers(allLayers)
    
    // Clear loading state after brief delay
    const timeout = setTimeout(() => {
      setIsUpdatingLayers(false)
    }, 150)

    return () => clearTimeout(timeout)
  }, [mapLoaded, allLayers, updateLayers])

  // Pass the map instance up to the parent once it is loaded
  const onMapReadyRef = useRef(onMapReady)
  onMapReadyRef.current = onMapReady

  useEffect(() => {
    if (mapLoaded && map.current) {
      onMapReadyRef.current?.(map.current)
    }
  }, [mapLoaded, map])

  useEffect(() => {
    return () => onMapReadyRef.current?.(null)
  }, [])

  const unavailable = tokenMissing ? 'token' : mapFailed && !mapLoaded ? 'error' : null

  return (
    <div className={`relative bg-stock-50 ${className}`}>
      <div ref={mapContainerRef} className="w-full h-full" data-map-container />
      {unavailable ? (
        <div className="absolute inset-0">
          <MapUnavailable reason={unavailable} />
        </div>
      ) : (
        !mapLoaded && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 bg-stock-50" role="status">
            <LoadingSpinner size="md" />
            <p className="label-caps">Harita yükleniyor...</p>
          </div>
        )
      )}
      {mapLoaded && isUpdatingLayers && (
        <div className="absolute top-2 left-2 flex items-center gap-2 border border-navy-900 bg-coupon px-2.5 py-1.5" role="status">
          <LoadingSpinner size="sm" />
          <span className="label-caps text-xs">Katmanlar güncelleniyor...</span>
        </div>
      )}

      {hoveredVehicle && mapLoaded && (
        <VehicleTooltip
          point={hoveredVehicle}
          x={hoverPosition.x}
          y={hoverPosition.y}
        />
      )}
    </div>
  )
}
