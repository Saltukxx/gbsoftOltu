import { useState, useEffect, useMemo, useRef } from 'react'
import { optimizeRoutePath, simplifyPath } from '@/utils/routeOptimization'
import type { VehicleRouteSegment } from '@/types/vehicles'

interface UseOptimizedRoutesOptions {
  routeSegments: VehicleRouteSegment[]
  enabled?: boolean
  optimizationLevel?: 'none' | 'simplify' | 'full' // Optimization level
}

interface SnappedRoute {
  path: [number, number][]
  /** endTime of the raw segment the snapped path was computed from */
  endTime: string
}

const DEBOUNCE_MS = 1500
// Time window bucket: live location updates inside the same bucket do not trigger new requests
const WINDOW_BUCKET_MS = 10 * 60 * 1000

const bucket = (iso: string) => Math.floor(new Date(iso).getTime() / WINDOW_BUCKET_MS)

/**
 * Hook to snap vehicle routes to roads for display.
 *
 * Mapbox Directions is only called when the set of vehicles or the (bucketed) time
 * window changes, debounced, and in-flight work is aborted when inputs change.
 * Points recorded after the last snapping are appended as raw GPS points.
 */
export function useOptimizedRoutes({
  routeSegments,
  enabled = true,
  optimizationLevel = 'full'
}: UseOptimizedRoutesOptions) {
  const [snappedRoutes, setSnappedRoutes] = useState<Map<string, SnappedRoute>>(new Map())
  const [isOptimizing, setIsOptimizing] = useState(false)

  // Latest segments for the async worker without making them an effect dependency
  const segmentsRef = useRef(routeSegments)
  segmentsRef.current = routeSegments

  // Recompute only when vehicles or the time window change
  const signature = useMemo(
    () =>
      routeSegments
        .map((segment) => `${segment.vehicleId}:${bucket(segment.startTime)}-${bucket(segment.endTime)}`)
        .sort()
        .join('|'),
    [routeSegments]
  )

  useEffect(() => {
    if (!enabled || !signature) {
      setSnappedRoutes(new Map())
      setIsOptimizing(false)
      return
    }

    const controller = new AbortController()
    let cancelled = false

    const timer = setTimeout(async () => {
      setIsOptimizing(true)
      const segments = segmentsRef.current
      const result = new Map<string, SnappedRoute>()

      try {
        // Sequential: the request cap in routeOptimization limits total API usage
        for (const segment of segments) {
          if (cancelled) return
          let path: [number, number][]
          if (optimizationLevel === 'none') {
            path = segment.path
          } else if (optimizationLevel === 'simplify') {
            path = simplifyPath(segment.path, 0.0001)
          } else {
            path = await optimizeRoutePath(segment.path, {
              maxWaypoints: 25,
              minDistance: 100,
              signal: controller.signal
            })
          }
          if (cancelled) return
          result.set(segment.vehicleId, { path, endTime: segment.endTime })
          setSnappedRoutes(new Map(result))
        }
      } catch (error) {
        if ((error as any)?.name !== 'AbortError') {
          console.warn('Route snapping failed:', error)
        }
      } finally {
        if (!cancelled) setIsOptimizing(false)
      }
    }, DEBOUNCE_MS)

    return () => {
      cancelled = true
      clearTimeout(timer)
      controller.abort()
    }
  }, [signature, enabled, optimizationLevel])

  // Snapped path (+ raw points recorded after it) with the raw path as fallback
  const finalRoutes = useMemo(() => {
    return routeSegments.map((segment) => {
      const snapped = snappedRoutes.get(segment.vehicleId)
      if (!snapped || snapped.path.length === 0) return segment

      let path = snapped.path
      if (segment.endTime > snapped.endTime && segment.timestamps.length === segment.path.length) {
        const newer = segment.path.filter((_point, index) => segment.timestamps[index] > snapped.endTime)
        path = [...snapped.path, ...newer]
      }
      return { ...segment, path }
    })
  }, [routeSegments, snappedRoutes])

  return {
    optimizedRoutes: finalRoutes,
    isOptimizing,
    hasOptimizedRoutes: snappedRoutes.size > 0
  }
}
