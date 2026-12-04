/**
 * Route Optimization Constraints
 * Handles validation and enforcement of route constraints
 */

import type { TSPNode, RouteConstraints, VehicleProfile } from './types';
import { nodeDistance } from './utils';

/** Accept a Map, a plain object ({id: value}) or an array of [id, value] pairs. */
function toMap<V>(value: unknown): Map<string, V> | undefined {
  if (value === undefined || value === null) return undefined;
  if (value instanceof Map) return value as Map<string, V>;
  if (Array.isArray(value)) {
    return new Map(
      value
        .filter((entry): entry is [unknown, V] => Array.isArray(entry) && entry.length === 2)
        .map(([k, v]) => [String(k), v])
    );
  }
  if (typeof value === 'object') {
    return new Map(Object.entries(value as Record<string, V>));
  }
  return undefined;
}

/** Accept a Set or an array of ids. */
function toSet(value: unknown): Set<string> | undefined {
  if (value === undefined || value === null) return undefined;
  if (value instanceof Set) return value as Set<string>;
  if (Array.isArray(value)) return new Set(value.map(String));
  return undefined;
}

/**
 * Normalize constraints coming from JSON (arrays / plain objects) into the
 * Map / Set shapes RouteConstraints uses.
 */
export function normalizeConstraints(raw: unknown): RouteConstraints | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const c = raw as Record<string, any>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  return {
    timeWindows: toMap<{ earliest: number; latest: number }>(c.timeWindows),
    maxRouteDuration: num(c.maxRouteDuration),
    maxRouteDistance: num(c.maxRouteDistance),
    vehicleCapacity: num(c.vehicleCapacity),
    nodeCapacities: toMap<number>(c.nodeCapacities),
    mandatoryNodes: toSet(c.mandatoryNodes),
    forbiddenEdges: Array.isArray(c.forbiddenEdges)
      ? c.forbiddenEdges
          .filter((e: unknown) => Array.isArray(e) && e.length === 2)
          .map((e: unknown[]) => [String(e[0]), String(e[1])] as [string, string])
      : undefined,
    serviceTime: num(c.serviceTime),
    nodeServiceTimes: toMap<number>(c.nodeServiceTimes),
    maxStops: num(c.maxStops),
    breakAfterHours: num(c.breakAfterHours),
    breakDuration: num(c.breakDuration),
  };
}

/**
 * Constraint validator class
 */
export class ConstraintValidator {
  private constraints: RouteConstraints;
  private distanceMatrix: number[][];
  private vehicle?: VehicleProfile;
  private indexById?: Map<string, number>;

  constructor(
    constraints: RouteConstraints,
    distanceMatrix: number[][],
    vehicle?: VehicleProfile,
    indexById?: Map<string, number>
  ) {
    this.constraints = constraints;
    this.distanceMatrix = distanceMatrix;
    this.vehicle = vehicle;
    this.indexById = indexById;
  }

  /**
   * Validate if a route satisfies all constraints
   */
  validateRoute(sequence: TSPNode[]): {
    valid: boolean;
    violations: string[];
  } {
    const violations: string[] = [];

    // Check max stops
    if (this.constraints.maxStops && sequence.length > this.constraints.maxStops) {
      violations.push(`Route exceeds maximum stops (${this.constraints.maxStops})`);
    }

    // Check mandatory nodes
    if (this.constraints.mandatoryNodes && this.constraints.mandatoryNodes.size > 0) {
      const visitedIds = new Set(sequence.map(n => n.id));
      for (const mandatoryId of this.constraints.mandatoryNodes) {
        if (!visitedIds.has(mandatoryId)) {
          violations.push(`Mandatory node ${mandatoryId} not visited`);
        }
      }
    }

    // Check maximum distance
    const totalDistance = this.calculateRouteDistance(sequence);
    if (this.constraints.maxRouteDistance && totalDistance > this.constraints.maxRouteDistance) {
      violations.push(
        `Route distance ${totalDistance.toFixed(0)}m exceeds maximum ${this.constraints.maxRouteDistance}m`
      );
    }

    // Check maximum duration
    const totalTime = this.calculateRouteDuration(sequence);
    if (this.constraints.maxRouteDuration && totalTime > this.constraints.maxRouteDuration) {
      violations.push(
        `Route duration ${totalTime.toFixed(0)}min exceeds maximum ${this.constraints.maxRouteDuration}min`
      );
    }

    // Check vehicle capacity
    if (this.constraints.vehicleCapacity && this.constraints.nodeCapacities) {
      let totalCapacity = 0;
      for (const node of sequence) {
        const nodeCapacity = this.constraints.nodeCapacities.get(node.id) || 0;
        totalCapacity += nodeCapacity;
      }

      if (totalCapacity > this.constraints.vehicleCapacity) {
        violations.push(
          `Total capacity ${totalCapacity} exceeds vehicle capacity ${this.constraints.vehicleCapacity}`
        );
      }
    }

    // Check time windows
    if (this.constraints.timeWindows && this.constraints.timeWindows.size > 0) {
      let currentTime = 0;

      for (let i = 0; i < sequence.length; i++) {
        const node = sequence[i];
        const timeWindow = this.constraints.timeWindows.get(node.id);

        if (timeWindow) {
          if (currentTime < timeWindow.earliest) {
            // Arrive early, wait until earliest time
            currentTime = timeWindow.earliest;
          }

          if (currentTime > timeWindow.latest) {
            violations.push(
              `Node ${node.id} visited after time window closes (${currentTime.toFixed(0)}min > ${timeWindow.latest}min)`
            );
          }
        }

        // Add service time
        const serviceTime = this.constraints.nodeServiceTimes?.get(node.id) || this.constraints.serviceTime || 0;
        currentTime += serviceTime;

        // Add travel time to next node
        if (i < sequence.length - 1) {
          const nextNode = sequence[i + 1];
          const distance = this.getDistance(node, nextNode);
          const travelTime = this.calculateTravelTime(distance);
          currentTime += travelTime;
        }
      }
    }

    // Check forbidden edges
    if (this.constraints.forbiddenEdges && this.constraints.forbiddenEdges.length > 0) {
      const forbiddenSet = new Set(
        this.constraints.forbiddenEdges.map(([a, b]) => `${a}-${b}`)
      );

      for (let i = 0; i < sequence.length - 1; i++) {
        const edge = `${sequence[i].id}-${sequence[i + 1].id}`;
        const reverseEdge = `${sequence[i + 1].id}-${sequence[i].id}`;

        if (forbiddenSet.has(edge) || forbiddenSet.has(reverseEdge)) {
          violations.push(`Forbidden edge: ${sequence[i].id} -> ${sequence[i + 1].id}`);
        }
      }
    }

    return {
      valid: violations.length === 0,
      violations,
    };
  }

  /**
   * Check if a swap operation violates constraints
   */
  isSwapValid(
    sequence: TSPNode[],
    index1: number,
    index2: number
  ): boolean {
    // Create swapped sequence
    const swapped = [...sequence];
    [swapped[index1], swapped[index2]] = [swapped[index2], swapped[index1]];

    // Validate swapped sequence
    const result = this.validateRoute(swapped);
    return result.valid;
  }

  /**
   * Filter nodes based on constraints
   */
  filterValidNodes(nodes: TSPNode[], pinnedIds: Set<string> = new Set()): TSPNode[] {
    // If max stops constraint exists, keep pinned (e.g. start) and mandatory nodes first
    if (this.constraints.maxStops && nodes.length > this.constraints.maxStops) {
      const isKept = (n: TSPNode) => pinnedIds.has(n.id) || !!this.constraints.mandatoryNodes?.has(n.id);
      const kept = nodes.filter(isKept);
      const optional = nodes
        .filter(n => !isKept(n))
        .sort((a, b) => (b.priority || 0) - (a.priority || 0));

      const maxOptional = Math.max(0, this.constraints.maxStops - kept.length);
      const selected = new Set([...kept, ...optional.slice(0, maxOptional)].map(n => n.id));
      // Preserve original order (start node stays first)
      return nodes.filter(n => selected.has(n.id));
    }

    return nodes;
  }

  /**
   * Calculate total route distance
   */
  private calculateRouteDistance(sequence: TSPNode[]): number {
    let distance = 0;

    for (let i = 0; i < sequence.length - 1; i++) {
      distance += this.getDistance(sequence[i], sequence[i + 1]);
    }

    return distance;
  }

  /**
   * Calculate total route duration including service times
   */
  private calculateRouteDuration(sequence: TSPNode[]): number {
    let duration = 0;

    for (let i = 0; i < sequence.length; i++) {
      const node = sequence[i];

      // Add service time
      const serviceTime = this.constraints.nodeServiceTimes?.get(node.id) || this.constraints.serviceTime || 0;
      duration += serviceTime;

      // Add travel time to next node
      if (i < sequence.length - 1) {
        const distance = this.getDistance(node, sequence[i + 1]);
        duration += this.calculateTravelTime(distance);
      }
    }

    // Add break times if necessary
    if (this.constraints.breakAfterHours && this.constraints.breakDuration) {
      const breakInterval = this.constraints.breakAfterHours * 60; // Convert to minutes
      const numBreaks = Math.floor(duration / breakInterval);
      duration += numBreaks * this.constraints.breakDuration;
    }

    return duration;
  }

  /**
   * Get distance between two nodes
   */
  private getDistance(node1: TSPNode, node2: TSPNode): number {
    return nodeDistance(node1, node2, this.distanceMatrix, this.indexById);
  }

  /**
   * Calculate travel time based on distance and vehicle speed
   */
  private calculateTravelTime(distanceMeters: number): number {
    const averageSpeed = this.vehicle?.averageSpeed || 30; // km/h
    const distanceKm = distanceMeters / 1000;
    return (distanceKm / averageSpeed) * 60; // Convert to minutes
  }

  /**
   * Get penalty score for constraint violations
   * Used in optimization to discourage invalid solutions
   */
  getPenaltyScore(sequence: TSPNode[]): number {
    const result = this.validateRoute(sequence);

    if (result.valid) return 0;

    let penalty = 0;

    // Apply penalties based on violation type
    for (const violation of result.violations) {
      if (violation.includes('Mandatory node')) {
        penalty += 1000000; // Very high penalty for missing mandatory nodes
      } else if (violation.includes('Forbidden edge')) {
        penalty += 500000; // High penalty for forbidden edges
      } else if (violation.includes('time window')) {
        penalty += 100000; // High penalty for time window violations
      } else if (violation.includes('capacity')) {
        penalty += 50000; // Medium penalty for capacity violations
      } else if (violation.includes('distance') || violation.includes('duration')) {
        penalty += 10000; // Lower penalty for distance/duration overruns
      } else if (violation.includes('maximum stops')) {
        penalty += 5000; // Low penalty for too many stops
      }
    }

    return penalty;
  }
}

/**
 * Apply node-filtering constraints (maxStops, mandatory nodes).
 * Returns the subset of nodes to route, in original order; pinned ids are always kept.
 * Callers must rebuild their distance matrix / index map for the returned nodes.
 */
export function applyConstraints(
  nodes: TSPNode[],
  constraints: RouteConstraints,
  vehicle?: VehicleProfile,
  pinnedIds: Set<string> = new Set()
): TSPNode[] {
  const validator = new ConstraintValidator(constraints, [], vehicle);
  const filtered = validator.filterValidNodes(nodes, pinnedIds);

  // Ensure mandatory nodes are included
  if (constraints.mandatoryNodes && constraints.mandatoryNodes.size > 0) {
    const ids = new Set(filtered.map(n => n.id));
    for (const mandatoryId of constraints.mandatoryNodes) {
      if (!ids.has(mandatoryId)) {
        const node = nodes.find(n => n.id === mandatoryId);
        if (node) filtered.push(node);
      }
    }
  }

  return filtered;
}
