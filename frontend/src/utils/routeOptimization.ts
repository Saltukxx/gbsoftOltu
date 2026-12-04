/**
 * Route optimization utilities
 * Converts straight-line GPS paths to road-following routes using Mapbox Directions API
 */

interface MapboxDirectionsResponse {
  routes: Array<{
    geometry: {
      coordinates: [number, number][]
    }
    distance: number
    duration: number
  }>
}

interface RouteCacheEntry {
  path: [number, number][]
  timestamp: number
}

// Cache for optimized routes to avoid excessive API calls
const routeCache = new Map<string, RouteCacheEntry>()
const CACHE_TTL = 1000 * 60 * 60 // 1 hour cache

// Hard cap on Mapbox Directions requests (per browser tab) to protect quota
const MAX_REQUESTS_PER_MINUTE = 20
// Mapbox Directions accepts at most 25 coordinates per request
const MAX_DIRECTIONS_COORDINATES = 25
const requestTimestamps: number[] = []

function acquireRequestSlot(): boolean {
  const now = Date.now()
  while (requestTimestamps.length > 0 && now - requestTimestamps[0] > 60_000) {
    requestTimestamps.shift()
  }
  if (requestTimestamps.length >= MAX_REQUESTS_PER_MINUTE) return false
  requestTimestamps.push(now)
  return true
}

/**
 * Generate cache key from waypoint coordinates
 */
function getCacheKey(waypoints: [number, number][]): string {
  return waypoints.map(([lng, lat]) => `${lng.toFixed(4)},${lat.toFixed(4)}`).join(';')
}

const isAbortError = (error: unknown) => (error as any)?.name === 'AbortError'

/**
 * Get a road-following route through all waypoints with a single Mapbox Directions request.
 * Falls back to the straight waypoint path when no token is set, the request cap is reached
 * or the request fails. Throws an AbortError when `signal` is aborted.
 */
async function getRouteThroughWaypoints(
  waypoints: [number, number][],
  signal?: AbortSignal
): Promise<[number, number][]> {
  if (waypoints.length < 2) return waypoints

  const cacheKey = getCacheKey(waypoints)
  const cached = routeCache.get(cacheKey)
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.path
  }

  const mapboxToken = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN
  if (!mapboxToken || !acquireRequestSlot()) {
    return waypoints
  }

  try {
    const coordinates = waypoints.map(([lng, lat]) => `${lng},${lat}`).join(';')
    const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${coordinates}?geometries=geojson&overview=full&access_token=${mapboxToken}`

    const response = await fetch(url, { signal })
    if (!response.ok) {
      throw new Error(`Mapbox API error: ${response.status}`)
    }

    const data: MapboxDirectionsResponse = await response.json()

    if (data.routes && data.routes.length > 0) {
      const route = data.routes[0].geometry.coordinates
      routeCache.set(cacheKey, { path: route, timestamp: Date.now() })
      return route
    }

    return waypoints
  } catch (error) {
    if (isAbortError(error)) throw error
    console.warn('Failed to get optimized route, using straight line:', error)
    return waypoints
  }
}

/**
 * Optimize a path by getting a road-following route through selected waypoints.
 * Uses one Directions request per path (max 25 waypoints).
 */
export async function optimizeRoutePath(
  path: [number, number][],
  options: {
    maxWaypoints?: number // Maximum waypoints to use for routing (default/max: 25)
    minDistance?: number // Minimum distance (meters) between waypoints (default: 100)
    signal?: AbortSignal
  } = {}
): Promise<[number, number][]> {
  if (path.length < 2) return path

  const { minDistance = 100, signal } = options
  const maxWaypoints = Math.min(options.maxWaypoints ?? MAX_DIRECTIONS_COORDINATES, MAX_DIRECTIONS_COORDINATES)

  const waypoints = path.length <= maxWaypoints
    ? path
    : selectKeyWaypoints(path, maxWaypoints, minDistance)

  return getRouteThroughWaypoints(waypoints, signal)
}

/**
 * Select key waypoints from a path
 * Prioritizes points with significant direction changes or distance
 */
function selectKeyWaypoints(
  path: [number, number][],
  maxPoints: number,
  minDistance: number
): [number, number][] {
  if (path.length <= maxPoints) return path

  
  // Calculate distances and angles between consecutive points
  const segments: Array<{
    index: number
    distance: number
    angleChange: number
    score: number
  }> = []

  for (let i = 1; i < path.length - 1; i++) {
    const prev = path[i - 1]
    const curr = path[i]
    const next = path[i + 1]

    // Calculate distance
    const dist = calculateDistance(prev, curr)
    
    // Calculate angle change
    const angle1 = calculateBearing(prev, curr)
    const angle2 = calculateBearing(curr, next)
    const angleChange = Math.abs(angle2 - angle1)
    const normalizedAngleChange = angleChange > 180 ? 360 - angleChange : angleChange

    // Score: prioritize points with significant distance and direction changes
    const score = dist * 0.7 + normalizedAngleChange * 0.3

    segments.push({ index: i, distance: dist, angleChange: normalizedAngleChange, score })
  }

  // Sort by score and select top points
  segments.sort((a, b) => b.score - a.score)
  
  const selectedIndices = new Set<number>([0, path.length - 1]) // Always include start and end
  
  for (const segment of segments) {
    if (selectedIndices.size >= maxPoints) break
    
    // Check minimum distance from already selected points
    let tooClose = false
    for (const selectedIdx of selectedIndices) {
      const dist = calculateDistance(path[selectedIdx], path[segment.index])
      if (dist < minDistance) {
        tooClose = true
        break
      }
    }
    
    if (!tooClose && segment.distance >= minDistance) {
      selectedIndices.add(segment.index)
    }
  }

  // Sort selected indices and build waypoint array
  const sortedIndices = Array.from(selectedIndices).sort((a, b) => a - b)
  return sortedIndices.map(idx => path[idx])
}

/**
 * Calculate distance between two coordinates in meters (Haversine formula)
 */
export function calculateDistance(
  point1: [number, number],
  point2: [number, number]
): number {
  const R = 6371000 // Earth radius in meters
  const lat1 = (point1[1] * Math.PI) / 180
  const lat2 = (point2[1] * Math.PI) / 180
  const deltaLat = ((point2[1] - point1[1]) * Math.PI) / 180
  const deltaLon = ((point2[0] - point1[0]) * Math.PI) / 180

  const a =
    Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
    Math.cos(lat1) *
      Math.cos(lat2) *
      Math.sin(deltaLon / 2) *
      Math.sin(deltaLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))

  return R * c
}

/**
 * Calculate bearing (direction) between two points in degrees
 */
export function calculateBearing(
  point1: [number, number],
  point2: [number, number]
): number {
  const lat1 = (point1[1] * Math.PI) / 180
  const lat2 = (point2[1] * Math.PI) / 180
  const deltaLon = ((point2[0] - point1[0]) * Math.PI) / 180

  const y = Math.sin(deltaLon) * Math.cos(lat2)
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLon)

  const bearing = (Math.atan2(y, x) * 180) / Math.PI
  return (bearing + 360) % 360
}

/**
 * Simplify path using Douglas-Peucker algorithm
 * Reduces number of points while maintaining shape
 */
export function simplifyPath(
  path: [number, number][],
  tolerance: number = 0.0001
): [number, number][] {
  if (path.length <= 2) return path

  const simplified: [number, number][] = [path[0]]
  
  function douglasPeucker(
    points: [number, number][],
    start: number,
    end: number,
    tolerance: number
  ): void {
    if (end - start <= 1) return

    let maxDistance = 0
    let maxIndex = start

    const startPoint = points[start]
    const endPoint = points[end]

    for (let i = start + 1; i < end; i++) {
      const distance = perpendicularDistance(points[i], startPoint, endPoint)
      if (distance > maxDistance) {
        maxDistance = distance
        maxIndex = i
      }
    }

    if (maxDistance > tolerance) {
      douglasPeucker(points, start, maxIndex, tolerance)
      simplified.push(points[maxIndex])
      douglasPeucker(points, maxIndex, end, tolerance)
    }
  }

  douglasPeucker(path, 0, path.length - 1, tolerance)
  simplified.push(path[path.length - 1])

  return simplified
}

/**
 * Calculate perpendicular distance from point to line segment
 */
function perpendicularDistance(
  point: [number, number],
  lineStart: [number, number],
  lineEnd: [number, number]
): number {
  const dx = lineEnd[0] - lineStart[0]
  const dy = lineEnd[1] - lineStart[1]
  const mag = Math.sqrt(dx * dx + dy * dy)
  
  if (mag < 0.00000001) {
    return calculateDistance(point, lineStart)
  }

  const u = ((point[0] - lineStart[0]) * dx + (point[1] - lineStart[1]) * dy) / (mag * mag)
  
  if (u < 0) {
    return calculateDistance(point, lineStart)
  } else if (u > 1) {
    return calculateDistance(point, lineEnd)
  }

  const intersection: [number, number] = [
    lineStart[0] + u * dx,
    lineStart[1] + u * dy
  ]
  
  return calculateDistance(point, intersection)
}

/**
 * Clear route cache (useful for testing or when routes need to be refreshed)
 */
export function clearRouteCache(): void {
  routeCache.clear()
}

