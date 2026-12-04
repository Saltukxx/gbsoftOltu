/**
 * TSP Solver for Route Optimization
 * Implements multiple algorithms: Nearest Neighbor, Genetic Algorithm, Ant Colony Optimization
 *
 * Conventions:
 * - nodes[0] is the start node and is pinned: every algorithm returns a sequence beginning with it.
 * - The distance matrix is indexed by position in `this.nodes`; ids are mapped with `indexById`
 *   (node ids are arbitrary strings such as UUIDs).
 * - Solves are time-capped and periodically yield to the event loop.
 */

import type {
  TSPNode,
  TSPSolution,
  TSPOptions,
  VehicleProfile,
  RouteConstraints,
} from './types';
import {
  buildDistanceMatrix,
  buildIndexMap,
  calculateRouteMetrics,
  calculateEfficiency,
  shuffleArray,
  randomInt,
  yieldToEventLoop,
} from './utils';
import { ConstraintValidator, applyConstraints } from './constraints';
import { logger } from '@/services/logger';

export const DEFAULT_TIME_LIMIT_MS = 5000;
export const MAX_TIME_LIMIT_MS = 15000;
const YIELD_EVERY_ITERATIONS = 10;

export class TSPSolver {
  private distanceMatrix: number[][] = [];
  private indexById: Map<string, number> = new Map();
  private nodes: TSPNode[] = [];
  private vehicle: VehicleProfile | undefined;
  private constraintValidator: ConstraintValidator | null = null;

  constructor(nodes: TSPNode[], vehicle?: VehicleProfile, constraints?: RouteConstraints) {
    this.vehicle = vehicle;

    // Filter nodes first (start node pinned), then build matrix/index map for the final set
    this.nodes = constraints && nodes.length > 0
      ? applyConstraints(nodes, constraints, vehicle, new Set([nodes[0].id]))
      : [...nodes];
    this.distanceMatrix = buildDistanceMatrix(this.nodes);
    this.indexById = buildIndexMap(this.nodes);

    if (constraints) {
      this.constraintValidator = new ConstraintValidator(
        constraints,
        this.distanceMatrix,
        vehicle,
        this.indexById
      );
    }
  }

  /** Nodes actually routed (after constraint filtering). */
  getNodes(): TSPNode[] {
    return this.nodes;
  }

  /**
   * Solve TSP using specified algorithm
   */
  async solve(options: TSPOptions): Promise<TSPSolution> {
    const {
      algorithm = 'hybrid',
      maxIterations = 1000,
      populationSize = 50,
      mutationRate = 0.1,
      eliteRatio = 0.2,
      priorityWeight = 0.3,
      fuelOptimization = true,
    } = options;
    const timeLimitMs = Math.min(
      Math.max(1, options.timeLimitMs ?? DEFAULT_TIME_LIMIT_MS),
      MAX_TIME_LIMIT_MS
    );

    if (this.nodes.length === 0) {
      throw new Error('No nodes to optimize');
    }

    const startTime = Date.now();
    let solution: TSPSolution;

    switch (algorithm) {
      case 'nearest_neighbor':
        solution = this.solveNearestNeighbor(priorityWeight);
        break;
      case 'genetic':
        solution = await this.solveGenetic({
          populationSize,
          maxIterations,
          mutationRate,
          eliteRatio,
          timeLimitMs,
          priorityWeight,
          fuelOptimization,
        });
        break;
      case 'ant_colony':
        solution = await this.solveAntColony({ maxIterations, timeLimitMs, priorityWeight });
        break;
      case 'hybrid':
      default:
        solution = await this.solveHybrid({
          maxIterations,
          populationSize,
          mutationRate,
          timeLimitMs,
          priorityWeight,
        });
        break;
    }

    logger.debug(`TSP solved in ${Date.now() - startTime}ms using ${algorithm} algorithm`);
    return solution;
  }

  /**
   * Nearest Neighbor Algorithm, starting at the pinned start node (index 0)
   */
  private solveNearestNeighbor(priorityWeight: number): TSPSolution {
    if (this.nodes.length === 1) {
      return this.createSolution([this.nodes[0]]);
    }

    const visited = new Set<number>([0]);
    const path: number[] = [0];
    let current = 0;

    while (visited.size < this.nodes.length) {
      let bestIndex = -1;
      let bestScore = -Infinity;

      for (let i = 0; i < this.nodes.length; i++) {
        if (visited.has(i)) continue;
        const distance = this.distanceMatrix[current][i];
        const distanceScore = 1000000 / (distance + 1);
        const priorityScore = this.nodes[i].priority * priorityWeight * 10000;
        const totalScore = distanceScore + priorityScore;
        if (totalScore > bestScore) {
          bestScore = totalScore;
          bestIndex = i;
        }
      }

      if (bestIndex === -1) break;
      current = bestIndex;
      path.push(current);
      visited.add(current);
    }

    return this.createSolution(path.map(i => this.nodes[i]));
  }

  /**
   * Genetic Algorithm. Individuals are permutations of the non-start nodes (1..n-1);
   * the route is always [0, ...individual].
   */
  private async solveGenetic(options: {
    populationSize: number;
    maxIterations: number;
    mutationRate: number;
    eliteRatio: number;
    timeLimitMs: number;
    priorityWeight: number;
    fuelOptimization: boolean;
  }): Promise<TSPSolution> {
    if (this.nodes.length < 3) {
      return this.solveNearestNeighbor(options.priorityWeight);
    }

    const { populationSize, maxIterations, mutationRate, eliteRatio, timeLimitMs, priorityWeight } = options;
    const startTime = Date.now();

    const tailIndices = this.nodes.map((_, i) => i).slice(1);
    let population: number[][] = [];
    // Seed with the nearest-neighbor tour for a good starting point
    const nn = this.solveNearestNeighbor(priorityWeight).sequence.map(n => this.indexById.get(n.id)!);
    population.push(nn.slice(1));
    while (population.length < populationSize) {
      population.push(shuffleArray(tailIndices));
    }

    let bestTail: number[] = population[0];
    let bestFitness = -Infinity;

    for (let iteration = 0; iteration < maxIterations; iteration++) {
      if (Date.now() - startTime > timeLimitMs) {
        logger.debug(`Genetic algorithm stopped at iteration ${iteration} due to time limit`);
        break;
      }
      if (iteration > 0 && iteration % YIELD_EVERY_ITERATIONS === 0) {
        await yieldToEventLoop();
      }

      const fitnesses = population.map(tail => this.evaluateFitness([0, ...tail], priorityWeight));

      let currentBestIndex = 0;
      for (let i = 1; i < fitnesses.length; i++) {
        if (fitnesses[i] > fitnesses[currentBestIndex]) currentBestIndex = i;
      }
      if (fitnesses[currentBestIndex] > bestFitness) {
        bestFitness = fitnesses[currentBestIndex];
        bestTail = [...population[currentBestIndex]];
      }

      const eliteCount = Math.max(1, Math.floor(populationSize * eliteRatio));
      const newPopulation: number[][] = population
        .map((individual, i) => ({ individual, fitness: fitnesses[i] }))
        .sort((a, b) => b.fitness - a.fitness)
        .slice(0, eliteCount)
        .map(item => item.individual);

      while (newPopulation.length < populationSize) {
        const parent1 = this.tournamentSelection(population, fitnesses, 3);
        const parent2 = this.tournamentSelection(population, fitnesses, 3);
        const offspring = this.orderCrossover(parent1, parent2);
        if (Math.random() < mutationRate) {
          this.swapMutation(offspring);
        }
        newPopulation.push(offspring);
      }

      population = newPopulation;
    }

    return this.createSolution([0, ...bestTail].map(i => this.nodes[i]));
  }

  /**
   * Ant Colony Optimization. Every ant starts at the pinned start node (index 0).
   */
  private async solveAntColony(options: {
    maxIterations: number;
    timeLimitMs: number;
    priorityWeight: number;
  }): Promise<TSPSolution> {
    if (this.nodes.length < 3) {
      return this.solveNearestNeighbor(options.priorityWeight);
    }

    const { maxIterations, timeLimitMs, priorityWeight } = options;
    const startTime = Date.now();

    const n = this.nodes.length;
    const numAnts = Math.min(20, n);
    const alpha = 1.0;
    const beta = 2.0;
    const evaporationRate = 0.5;
    const pheromoneDeposit = 100.0;

    const pheromones: number[][] = Array.from({ length: n }, () => Array(n).fill(1.0));

    let bestPath: number[] = [];
    let bestDistance = Infinity;

    const pathDistance = (path: number[]) => {
      let d = 0;
      for (let i = 0; i < path.length - 1; i++) d += this.distanceMatrix[path[i]][path[i + 1]];
      return d;
    };

    for (let iteration = 0; iteration < maxIterations; iteration++) {
      if (Date.now() - startTime > timeLimitMs) {
        logger.debug(`ACO stopped at iteration ${iteration} due to time limit`);
        break;
      }
      if (iteration > 0 && iteration % YIELD_EVERY_ITERATIONS === 0) {
        await yieldToEventLoop();
      }

      const paths: number[][] = [];

      for (let ant = 0; ant < numAnts; ant++) {
        let current = 0;
        const path: number[] = [0];
        const visited = new Set<number>([0]);

        while (visited.size < n) {
          const probabilities: number[] = new Array(n).fill(0);
          let sum = 0;
          for (let j = 0; j < n; j++) {
            if (visited.has(j)) continue;
            const pheromone = Math.pow(pheromones[current][j], alpha);
            const heuristic = Math.pow(1 / (this.distanceMatrix[current][j] + 1), beta);
            const priority = 1 + this.nodes[j].priority * priorityWeight;
            probabilities[j] = pheromone * heuristic * priority;
            sum += probabilities[j];
          }

          let next = -1;
          let rand = Math.random() * sum;
          for (let j = 0; j < n; j++) {
            if (probabilities[j] <= 0) continue;
            rand -= probabilities[j];
            if (rand <= 0) {
              next = j;
              break;
            }
          }
          if (next === -1) {
            for (let j = 0; j < n; j++) {
              if (!visited.has(j)) {
                next = j;
                break;
              }
            }
          }

          current = next;
          path.push(current);
          visited.add(current);
        }

        paths.push(path);
        const distance = pathDistance(path);
        if (distance < bestDistance) {
          bestDistance = distance;
          bestPath = [...path];
        }
      }

      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          pheromones[i][j] *= 1 - evaporationRate;
        }
      }

      for (const path of paths) {
        const deposit = pheromoneDeposit / (pathDistance(path) + 1);
        for (let i = 0; i < path.length - 1; i++) {
          pheromones[path[i]][path[i + 1]] += deposit;
          pheromones[path[i + 1]][path[i]] += deposit;
        }
      }
    }

    return this.createSolution(bestPath.map(i => this.nodes[i]));
  }

  /**
   * Hybrid: runs NN, GA and ACO (sharing the time budget) and returns the shortest.
   */
  private async solveHybrid(options: {
    maxIterations: number;
    populationSize: number;
    mutationRate: number;
    timeLimitMs: number;
    priorityWeight: number;
  }): Promise<TSPSolution> {
    const timePerAlgorithm = Math.max(1, Math.floor(options.timeLimitMs / 2));

    const nn = this.solveNearestNeighbor(options.priorityWeight);
    const ga = await this.solveGenetic({
      ...options,
      timeLimitMs: timePerAlgorithm,
      fuelOptimization: true,
      eliteRatio: 0.2,
    });
    const aco = await this.solveAntColony({ ...options, timeLimitMs: timePerAlgorithm });

    return [nn, ga, aco].reduce((best, current) =>
      current.totalDistance < best.totalDistance ? current : best
    );
  }

  /**
   * Fitness of a full route (index path starting at 0). Higher is better:
   * minus distance, plus a bonus for visiting high-priority nodes early, minus constraint penalties.
   */
  private evaluateFitness(route: number[], priorityWeight: number): number {
    let distance = 0;
    for (let i = 0; i < route.length - 1; i++) {
      distance += this.distanceMatrix[route[i]][route[i + 1]];
    }

    let fitness = -distance;

    if (priorityWeight > 0 && route.length > 1) {
      const meanEdge = distance / (route.length - 1);
      let bonus = 0;
      for (let pos = 1; pos < route.length; pos++) {
        bonus += (this.nodes[route[pos]].priority / 100) * (1 - pos / route.length);
      }
      fitness += priorityWeight * meanEdge * bonus;
    }

    if (this.constraintValidator) {
      fitness -= this.constraintValidator.getPenaltyScore(route.map(i => this.nodes[i]));
    }

    return fitness;
  }

  private tournamentSelection(population: number[][], fitnesses: number[], tournamentSize: number): number[] {
    let best = randomInt(0, population.length - 1);
    for (let i = 1; i < tournamentSize; i++) {
      const competitor = randomInt(0, population.length - 1);
      if (fitnesses[competitor] > fitnesses[best]) best = competitor;
    }
    return population[best];
  }

  /**
   * Order crossover (OX) on permutations
   */
  private orderCrossover(parent1: number[], parent2: number[]): number[] {
    const size = parent1.length;
    const start = randomInt(0, size - 1);
    const end = randomInt(start, size - 1);

    const offspring: number[] = Array(size).fill(-1);
    const used = new Set<number>();
    for (let i = start; i <= end; i++) {
      offspring[i] = parent1[i];
      used.add(parent1[i]);
    }

    let currentIndex = (end + 1) % size;
    for (let i = 0; i < size; i++) {
      const gene = parent2[(end + 1 + i) % size];
      if (!used.has(gene)) {
        offspring[currentIndex] = gene;
        used.add(gene);
        currentIndex = (currentIndex + 1) % size;
      }
    }

    return offspring;
  }

  private swapMutation(route: number[]): void {
    const i = randomInt(0, route.length - 1);
    const j = randomInt(0, route.length - 1);
    [route[i], route[j]] = [route[j], route[i]];
  }

  private createSolution(sequence: TSPNode[]): TSPSolution {
    const { totalDistance, totalTime, fuelCost } = calculateRouteMetrics(
      sequence,
      this.distanceMatrix,
      this.vehicle,
      this.indexById
    );

    const efficiency = calculateEfficiency(totalDistance, this.calculateNaiveDistance());

    return { sequence, totalDistance, totalTime, fuelCost, efficiency };
  }

  /** Distance of visiting the nodes in input order (baseline for efficiency). */
  private calculateNaiveDistance(): number {
    let distance = 0;
    for (let i = 0; i < this.nodes.length - 1; i++) {
      distance += this.distanceMatrix[i][i + 1];
    }
    return distance;
  }
}
