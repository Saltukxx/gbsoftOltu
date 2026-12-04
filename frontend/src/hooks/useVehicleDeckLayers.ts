import { useMemo } from 'react'
import { IconLayer, PathLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers'
import type { Layer } from '@deck.gl/core'
import type { VehicleDeckPoint, VehicleRouteSegment } from '@/types/vehicles'
import { ICON_MAPPING } from '@/types/vehicles'

/*
 * Kupon ve Mühür map palette (RGB from tailwind.config.js)
 * navy markers with white plate labels, stamp red for alarms,
 * navy dashed history trails, carbon outline for the selected vehicle.
 */
type RGBA = [number, number, number, number]
const NAVY: RGBA = [14, 28, 64, 255] // navy-900
const NAVY_TRAIL: RGBA = [14, 28, 64, 170]
const STAMP: RGBA = [196, 38, 46, 255] // stamp-500
const CARBON: RGBA = [75, 46, 131, 255] // carbon-700
const OFFLINE: RGBA = [110, 115, 128, 255] // stock-500
const WHITE: RGBA = [255, 255, 255, 255]

// The atlas icons are drawn opaque; using them as masks lets the palette tint them.
const MASKED_ICON_MAPPING = Object.fromEntries(
  Object.entries(ICON_MAPPING).map(([key, value]) => [key, { ...value, mask: true }])
)

interface DashSegment {
  vehicleId: string
  path: [number, number][]
}

/** Splits a lng/lat path into dash sub-paths (deck.gl core has no dashed PathLayer without extensions). */
function dashPath(vehicleId: string, path: [number, number][], dashM = 28, gapM = 18): DashSegment[] {
  const out: DashSegment[] = []
  if (path.length < 2) return out
  const period = dashM + gapM
  let offset = 0 // distance travelled along the whole path
  let current: [number, number][] | null = [path[0]]
  for (let i = 1; i < path.length; i++) {
    const [lng1, lat1] = path[i - 1]
    const [lng2, lat2] = path[i]
    const kx = 111320 * Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180))
    const dx = (lng2 - lng1) * kx
    const dy = (lat2 - lat1) * 110540
    const len = Math.hypot(dx, dy)
    if (len === 0) continue
    let t = 0
    while (t < len) {
      const phase = offset % period
      const inDash = phase < dashM
      const step = Math.min(len - t, inDash ? dashM - phase : period - phase)
      t += step
      offset += step
      const f = t / len
      const point: [number, number] = [lng1 + (lng2 - lng1) * f, lat1 + (lat2 - lat1) * f]
      if (inDash) {
        current = current ?? []
        current.push(point)
        if (offset % period >= dashM - 1e-6 || offset % period < 1e-6) {
          if (current.length > 1) out.push({ vehicleId, path: current })
          current = null
        }
      } else if (offset % period < 1e-6) {
        current = [point]
      }
    }
  }
  if (current && current.length > 1) out.push({ vehicleId, path: current })
  return out
}


interface UseVehicleDeckLayersOptions {
  vehiclePoints: VehicleDeckPoint[]
  routeSegments: VehicleRouteSegment[]
  iconAtlas: HTMLCanvasElement | null
  mapLoaded: boolean
  showVehicleLayer: boolean
  showRouteLayer: boolean
  showTripsLayer?: boolean
  selectedVehicleId: string | null
  onVehicleClick?: (point: VehicleDeckPoint) => void
  onVehicleHover?: (point: VehicleDeckPoint | null, event: any) => void
  /** Vehicles carrying an alarm (e.g. low fuel): drawn in stamp red */
  alarmVehicleIds?: ReadonlySet<string>
}

// Helper functions exported for use in other hooks if needed
// These are kept here for potential reuse but not used in this hook

/**
 * Hook to compose Deck.gl layers for vehicle visualization
 * Returns IconLayer for vehicles, PathLayer for routes, and optional TripsLayer for animation
 */
export function useVehicleDeckLayers({
  vehiclePoints,
  routeSegments,
  iconAtlas,
  mapLoaded,
  showVehicleLayer,
  showRouteLayer,
  showTripsLayer = false,
  selectedVehicleId,
  onVehicleClick,
  onVehicleHover,
  alarmVehicleIds
}: UseVehicleDeckLayersOptions): Layer[] {
  const alarmKey = alarmVehicleIds ? Array.from(alarmVehicleIds).sort().join(',') : ''

  return useMemo(() => {
    if (!mapLoaded) return []

    const layers: Layer[] = []

    // History trails: navy dashed; the selected vehicle's trail is solid and heavier
    if (showRouteLayer && routeSegments.length > 0 && !showTripsLayer) {
      const dashes = routeSegments
        .filter((d) => d.vehicleId !== selectedVehicleId)
        .flatMap((d) => dashPath(d.vehicleId, d.path))
      layers.push(
        new PathLayer<DashSegment>({
          id: 'vehicle-routes',
          data: dashes,
          pickable: false,
          getPath: (d) => d.path,
          widthUnits: 'pixels',
          getWidth: 3,
          getColor: NAVY_TRAIL,
          capRounded: false,
          jointRounded: true,
          parameters: { depthCompare: 'always' }
        })
      )
      const selected = routeSegments.filter((d) => d.vehicleId === selectedVehicleId)
      if (selected.length > 0) {
        layers.push(
          new PathLayer<VehicleRouteSegment>({
            id: 'vehicle-routes-selected',
            data: selected,
            pickable: false,
            getPath: (d) => d.path,
            widthUnits: 'pixels',
            getWidth: 4,
            getColor: NAVY,
            capRounded: true,
            jointRounded: true,
            parameters: { depthCompare: 'always' }
          })
        )
      }
    }

    // TripsLayer for animated route playback (optional)
    // NOTE: Full TripsLayer implementation requires timestamp data in route segments
    // For now, this is disabled as it requires additional data structure changes
    // To enable: add timestamps to VehicleRouteSegment and use TripsLayer from @deck.gl/geo-layers
    if (showTripsLayer && routeSegments.length > 0) {
      // Using PathLayer with enhanced styling for "trips" mode
      layers.push(
        new PathLayer<VehicleRouteSegment>({
          id: 'vehicle-trips',
          data: routeSegments,
          pickable: false,
          getPath: (d) => d.path,
          widthMinPixels: 3,
          widthMaxPixels: 10,
          getWidth: (d) => (selectedVehicleId === d.vehicleId ? 8 : 4),
          getColor: (d) => (selectedVehicleId === d.vehicleId ? NAVY : NAVY_TRAIL),
          capRounded: true,
          jointRounded: true,
          parameters: { depthCompare: 'always' },
          updateTriggers: {
            getWidth: selectedVehicleId,
            getColor: selectedVehicleId
          }
        })
      )
    }

    // IconLayer for vehicle markers
    // Note: For clustering with many vehicles (50+), consider implementing
    // ScatterplotLayer with clustering or custom clustering algorithm
    if (showVehicleLayer && iconAtlas && vehiclePoints.length > 0) {
      const isAlarm = (d: VehicleDeckPoint) => !!alarmVehicleIds?.has(d.vehicleId)
      const markerColor = (d: VehicleDeckPoint): RGBA =>
        isAlarm(d) ? STAMP : (d.status || 'ONLINE') === 'OFFLINE' ? OFFLINE : NAVY

      // Carbon outline under the selected vehicle
      const selectedPoints = vehiclePoints.filter((d) => d.vehicleId === selectedVehicleId)
      if (selectedPoints.length > 0) {
        layers.push(
          new ScatterplotLayer<VehicleDeckPoint>({
            id: 'vehicle-selected-ring',
            data: selectedPoints,
            pickable: false,
            radiusUnits: 'pixels',
            getRadius: 30,
            stroked: true,
            filled: true,
            getFillColor: [255, 255, 255, 220],
            getLineColor: CARBON,
            lineWidthUnits: 'pixels',
            getLineWidth: 3,
            getPosition: (d) => d.position,
            parameters: { depthCompare: 'always' }
          })
        )
      }

      layers.push(
        new IconLayer<VehicleDeckPoint>({
          id: 'vehicle-icons',
          data: vehiclePoints,
          pickable: true,
          // Canvas is accepted at runtime; deck.gl v9 typings only list Texture | string
          iconAtlas: iconAtlas as any,
          iconMapping: MASKED_ICON_MAPPING as any,
          getIcon: (d) => {
            const isSelected = selectedVehicleId === d.vehicleId
            const status = d.status || 'ONLINE'
            if (status === 'OFFLINE') return 'vehicleOffline'
            if (isSelected) return 'vehicleSelected'
            return 'vehicle'
          },
          sizeScale: 1,
          sizeUnits: 'pixels',
          sizeMinPixels: 24,
          sizeMaxPixels: 64,
          getSize: (d) => (selectedVehicleId === d.vehicleId ? 48 : 36),
          getPosition: (d) => d.position,
          getColor: markerColor,
          getAngle: (d) => {
            // Rotate icon based on heading (deck.gl uses counter-clockwise)
            const heading = d.heading ?? 0
            return (360 - heading) % 360
          },
          billboard: false, // icons rotate with the map
          parameters: {
            depthCompare: 'always',
            blend: true,
            blendColorSrcFactor: 'src-alpha',
            blendColorDstFactor: 'one-minus-src-alpha',
            blendAlphaSrcFactor: 'one',
            blendAlphaDstFactor: 'one-minus-src-alpha'
          },
          updateTriggers: {
            getIcon: [selectedVehicleId, vehiclePoints.map(v => v.status).join(',')],
            getSize: selectedVehicleId,
            getColor: [alarmKey, vehiclePoints.map(v => `${v.vehicleId}-${v.status}`).join(',')]
          },
          onClick: (info) => {
            const point = info?.object as VehicleDeckPoint | undefined
            if (point && onVehicleClick) {
              onVehicleClick(point)
            }
          },
          onHover: (info) => {
            if (onVehicleHover) {
              const point = info?.object as VehicleDeckPoint | undefined
              onVehicleHover(point || null, info)
            }
          }
        })
      )

      // Plate label: white condensed caps on a navy (alarm: stamp red) plate
      layers.push(
        new TextLayer<VehicleDeckPoint>({
          id: 'vehicle-plates',
          data: vehiclePoints,
          pickable: false,
          getPosition: (d) => d.position,
          getText: (d) => d.plateNumber.toLocaleUpperCase('tr-TR'),
          getSize: 13,
          sizeUnits: 'pixels',
          fontFamily: '"Sofia Sans Condensed Variable", "Sofia Sans Condensed", system-ui, sans-serif',
          fontWeight: 700,
          characterSet: 'auto',
          getColor: WHITE,
          background: true,
          getBackgroundColor: (d) =>
            selectedVehicleId === d.vehicleId && !isAlarm(d) ? CARBON : markerColor(d),
          backgroundPadding: [5, 2, 5, 2],
          getPixelOffset: (d) => (selectedVehicleId === d.vehicleId ? [0, 34] : [0, 20]),
          getTextAnchor: 'middle',
          getAlignmentBaseline: 'top',
          parameters: { depthCompare: 'always' },
          updateTriggers: {
            getPixelOffset: selectedVehicleId,
            getBackgroundColor: [selectedVehicleId, alarmKey, vehiclePoints.map(v => v.status).join(',')]
          }
        })
      )
    }

    return layers
  }, [
    mapLoaded,
    showRouteLayer,
    showTripsLayer,
    showVehicleLayer,
    routeSegments,
    vehiclePoints,
    iconAtlas,
    selectedVehicleId,
    onVehicleClick,
    onVehicleHover,
    alarmKey,
    alarmVehicleIds
  ])
}

