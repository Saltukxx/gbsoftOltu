/**
 * Utility functions for route optimization
 */

import type { TSPNode, VehicleProfile } from './types';

/**
 * Calculate Haversine distance between two points in meters
 */
export function calculateDistance(
  point1: [number, number],
  point2: [number, number]
): number {
  const [lng1, lat1] = point1;
  const [lng2, lat2] = point2;

  const R = 6371000; // Earth's radius in meters
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lng2 - lng1) * Math.PI) / 180;

  const a =
    Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c; // Distance in meters
}

/**
 * Build distance matrix for all node pairs
 */
export function buildDistanceMatrix(nodes: TSPNode[]): number[][] {
  const n = nodes.length;
  const matrix: number[][] = Array(n)
    .fill(null)
    .map(() => Array(n).fill(0));

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i !== j) {
        matrix[i][j] = calculateDistance(nodes[i].position, nodes[j].position);
      }
    }
  }

  return matrix;
}

/**
 * Calculate estimated fuel consumption based on distance and vehicle profile
 */
export function calculateFuelCost(
  distanceMeters: number,
  vehicle?: VehicleProfile
): number {
  if (!vehicle) {
    // Default: assume 10L/100km for diesel vehicle
    return (distanceMeters / 1000) * (10 / 100);
  }

  const distanceKm = distanceMeters / 1000;
  return distanceKm * (vehicle.fuelConsumptionRate / 100);
}

/**
 * Calculate estimated travel time based on distance and vehicle speed
 */
export function calculateTravelTime(
  distanceMeters: number,
  vehicle?: VehicleProfile
): number {
  const averageSpeed = vehicle?.averageSpeed || 30; // Default 30 km/h for city driving
  const distanceKm = distanceMeters / 1000;
  return (distanceKm / averageSpeed) * 60; // Return time in minutes
}

/**
 * Map node id -> index into the distance matrix built from the same node array.
 */
export function buildIndexMap(nodes: TSPNode[]): Map<string, number> {
  const map = new Map<string, number>();
  nodes.forEach((node, i) => map.set(node.id, i));
  return map;
}

/**
 * Distance between two nodes using the matrix when both ids are indexed, else Haversine.
 */
export function nodeDistance(
  a: TSPNode,
  b: TSPNode,
  distanceMatrix: number[][],
  indexById?: Map<string, number>
): number {
  const i = indexById?.get(a.id);
  const j = indexById?.get(b.id);
  if (i !== undefined && j !== undefined && distanceMatrix[i] && distanceMatrix[i][j] !== undefined) {
    return distanceMatrix[i][j];
  }
  return calculateDistance(a.position, b.position);
}

/**
 * Calculate total route metrics
 */
export function calculateRouteMetrics(
  sequence: TSPNode[],
  distanceMatrix: number[][],
  vehicle?: VehicleProfile,
  indexById?: Map<string, number>
): {
  totalDistance: number;
  totalTime: number;
  fuelCost: number;
} {
  let totalDistance = 0;

  for (let i = 0; i < sequence.length - 1; i++) {
    totalDistance += nodeDistance(sequence[i], sequence[i + 1], distanceMatrix, indexById);
  }

  const totalTime = calculateTravelTime(totalDistance, vehicle);
  const fuelCost = calculateFuelCost(totalDistance, vehicle);

  return { totalDistance, totalTime, fuelCost };
}

/**
 * Calculate efficiency score compared to naive (sequential) approach
 */
export function calculateEfficiency(
  optimizedDistance: number,
  naiveDistance: number
): number {
  if (naiveDistance === 0) return 100;
  const improvement = ((naiveDistance - optimizedDistance) / naiveDistance) * 100;
  return Math.max(0, Math.min(100, improvement));
}

/**
 * Shuffle array in place (Fisher-Yates algorithm)
 */
export function shuffleArray<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Generate random integer between min and max (inclusive)
 */
export function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Check if route is circular (starts and ends at same location)
 */
export function isCircularRoute(nodes: TSPNode[]): boolean {
  if (nodes.length < 2) return false;
  const start = nodes[0].position;
  const end = nodes[nodes.length - 1].position;
  return calculateDistance(start, end) < 10; // Within 10 meters
}

/**
 * Remove duplicate nodes: same id, or within `minDistanceMeters` of an already kept node
 * (not only consecutive ones). The first occurrence wins.
 */
export function removeDuplicateNodes(nodes: TSPNode[], minDistanceMeters: number = 1): TSPNode[] {
  const result: TSPNode[] = [];
  const seenIds = new Set<string>();

  for (const node of nodes) {
    if (seenIds.has(node.id)) continue;
    const tooClose = result.some(
      kept => calculateDistance(node.position, kept.position) <= minDistanceMeters
    );
    if (tooClose) continue;
    seenIds.add(node.id);
    result.push(node);
  }

  return result;
}

/** Yield to the event loop so long CPU-bound solves don't block request handling. */
export function yieldToEventLoop(): Promise<void> {
  return new Promise(resolve => setImmediate(resolve));
}
