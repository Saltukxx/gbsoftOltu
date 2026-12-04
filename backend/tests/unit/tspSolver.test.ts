jest.mock('@/db', () => ({ __esModule: true, default: {} }));

import { TSPSolver } from '@/services/routeOptimization/tspSolver';
import { removeDuplicateNodes, calculateRouteMetrics, buildDistanceMatrix, buildIndexMap, calculateDistance } from '@/services/routeOptimization/utils';
import { normalizeConstraints } from '@/services/routeOptimization/constraints';
import type { TSPNode } from '@/services/routeOptimization/types';

const uuid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;

function makeNodes(n: number): TSPNode[] {
  // start at index 0; other nodes scattered around Oltu with UUID ids
  const nodes: TSPNode[] = [{ id: 'start', position: [41.987, 40.54], priority: 0 }];
  for (let i = 1; i < n; i++) {
    nodes.push({
      id: uuid(i),
      position: [41.987 + Math.sin(i * 1.7) * 0.02, 40.54 + Math.cos(i * 2.3) * 0.02],
      priority: 50,
    });
  }
  return nodes;
}

describe('TSPSolver', () => {
  const algorithms = ['nearest_neighbor', 'genetic', 'ant_colony', 'hybrid'] as const;

  it.each(algorithms)('%s pins the start node and visits every node once', async (algorithm) => {
    const nodes = makeNodes(12);
    const solver = new TSPSolver(nodes);
    const solution = await solver.solve({ algorithm, maxIterations: 30, timeLimitMs: 500 });
    expect(solution.sequence[0].id).toBe('start');
    expect(new Set(solution.sequence.map(n => n.id)).size).toBe(nodes.length);
    expect(solution.sequence).toHaveLength(nodes.length);
  });

  it('computes distances via id->index map (UUID ids)', async () => {
    const nodes = makeNodes(6);
    const solver = new TSPSolver(nodes);
    const solution = await solver.solve({ algorithm: 'nearest_neighbor' });
    let expected = 0;
    for (let i = 0; i < solution.sequence.length - 1; i++) {
      expected += calculateDistance(solution.sequence[i].position, solution.sequence[i + 1].position);
    }
    expect(solution.totalDistance).toBeCloseTo(expected, 6);
  });

  it('calculateRouteMetrics uses the matrix with an index map', () => {
    const nodes = makeNodes(4);
    const matrix = buildDistanceMatrix(nodes);
    const reversed = [...nodes].reverse();
    const { totalDistance } = calculateRouteMetrics(reversed, matrix, undefined, buildIndexMap(nodes));
    expect(totalDistance).toBeCloseTo(matrix[3][2] + matrix[2][1] + matrix[1][0], 6);
  });

  it('rebuilds the matrix after constraint filtering (maxStops) and keeps the start', async () => {
    const nodes = makeNodes(10);
    const constraints = normalizeConstraints({ maxStops: 4, mandatoryNodes: [uuid(9)] })!;
    const solver = new TSPSolver(nodes, undefined, constraints);
    expect(solver.getNodes()).toHaveLength(4);
    const solution = await solver.solve({ algorithm: 'genetic', maxIterations: 20, timeLimitMs: 300 });
    expect(solution.sequence[0].id).toBe('start');
    expect(solution.sequence.map(n => n.id)).toContain(uuid(9));
    let expected = 0;
    for (let i = 0; i < solution.sequence.length - 1; i++) {
      expected += calculateDistance(solution.sequence[i].position, solution.sequence[i + 1].position);
    }
    expect(solution.totalDistance).toBeCloseTo(expected, 6);
  });

  it('normalizeConstraints accepts arrays and plain objects', () => {
    const c = normalizeConstraints({
      mandatoryNodes: ['a'],
      timeWindows: { a: { earliest: 0, latest: 10 } },
      nodeCapacities: [['a', 3]],
    })!;
    expect(c.mandatoryNodes!.has('a')).toBe(true);
    expect(c.timeWindows!.get('a')).toEqual({ earliest: 0, latest: 10 });
    expect(c.nodeCapacities!.get('a')).toBe(3);
  });

  it('removeDuplicateNodes removes non-consecutive duplicates by id and coordinates', () => {
    const a: TSPNode = { id: 'a', position: [41.0, 40.0], priority: 1 };
    const b: TSPNode = { id: 'b', position: [41.01, 40.0], priority: 1 };
    const aAgain: TSPNode = { id: 'a2', position: [41.0, 40.0], priority: 1 };
    const bSameId: TSPNode = { id: 'b', position: [42.0, 40.0], priority: 1 };
    expect(removeDuplicateNodes([a, b, aAgain, bSameId]).map(n => n.id)).toEqual(['a', 'b']);
  });
});
