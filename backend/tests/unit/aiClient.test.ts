jest.mock('axios', () => {
  const stub = () => ({
    get: jest.fn(),
    post: jest.fn(),
    interceptors: { request: { use: jest.fn() }, response: { use: jest.fn() } },
  });
  const create = jest.fn(stub);
  return { __esModule: true, default: { create }, create };
});

import axios from 'axios';
import { AIServiceClient, AIServiceUnavailableError, AI_TIMEOUTS, computeFallbackEmissions } from '@/services/aiClient';

const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('AI Service Client', () => {
  let aiClient: AIServiceClient;
  let http: { get: jest.Mock; post: jest.Mock; interceptors: any };

  beforeEach(() => {
    jest.clearAllMocks();
    http = {
      get: jest.fn(),
      post: jest.fn(),
      interceptors: { request: { use: jest.fn() }, response: { use: jest.fn() } },
    };
    mockedAxios.create.mockReturnValue(http as any);
    aiClient = new AIServiceClient();
  });

  afterEach(() => aiClient.stopHealthCheckMonitoring());

  describe('Health check', () => {
    it('does not start a health timer at construction', () => {
      expect((aiClient as any).healthTimer).toBeNull();
    });

    it('health failures mark the service unhealthy after 5 failures', async () => {
      http.get.mockRejectedValue(new Error('down'));
      for (let i = 0; i < 5; i++) await aiClient.checkHealth();
      expect(aiClient.getHealthStatus().isHealthy).toBe(false);
      expect(aiClient.getHealthStatus().healthCheckFailures).toBe(5);
    });

    it('a successful health check does not reset operation failures', async () => {
      http.post.mockRejectedValue(new Error('boom'));
      await aiClient.estimateEmissions({ vehicles: [], time_period: {} });
      await aiClient.estimateEmissions({ vehicles: [], time_period: {} });
      http.get.mockResolvedValue({ status: 200 });
      await aiClient.checkHealth();
      expect(aiClient.getHealthStatus().consecutiveFailures).toBe(2);
    });

    it('resetHealthStatus clears both counters', () => {
      (aiClient as any).operationFailures = 10;
      (aiClient as any).healthCheckFailures = 10;
      aiClient.resetHealthStatus();
      const status = aiClient.getHealthStatus();
      expect(status.isHealthy).toBe(true);
      expect(status.consecutiveFailures).toBe(0);
      expect(status.healthCheckFailures).toBe(0);
    });
  });

  describe('Shift generation (C1)', () => {
    it('uses a 90s timeout', async () => {
      http.post.mockResolvedValue({ data: { schedule: [], metrics: {} } });
      const body = { employees: [], constraints: {}, period: { start_date: '2026-01-05', end_date: '2026-01-11' } };
      await aiClient.generateShiftPlan(body);
      expect(http.post).toHaveBeenCalledWith('/ai/shifts/generate', body, { timeout: AI_TIMEOUTS.generateShifts });
      expect(AI_TIMEOUTS.generateShifts).toBe(90_000);
    });

    it('throws AIServiceUnavailableError instead of returning a fallback', async () => {
      http.post.mockRejectedValue(new Error('timeout of 90000ms exceeded'));
      await expect(aiClient.generateShiftPlan({})).rejects.toBeInstanceOf(AIServiceUnavailableError);
      expect(aiClient.getHealthStatus().consecutiveFailures).toBe(1);
    });

    it('fails fast while the circuit is open', async () => {
      (aiClient as any).operationFailures = 5;
      (aiClient as any).lastOperationFailureAt = Date.now();
      await expect(aiClient.generateShiftPlan({})).rejects.toBeInstanceOf(AIServiceUnavailableError);
      expect(http.post).not.toHaveBeenCalled();
    });
  });

  describe('Fallbacks match ai-service schemas', () => {
    it('fuel prediction fallback has FuelPredictionResponse fields', async () => {
      http.post.mockRejectedValue(new Error('unavailable'));
      const result = await aiClient.predictFuelConsumption({
        vehicle: { id: 'v1' },
        historical_data: [{ fuel_consumed: 50 }, { fuel_consumed: 60 }, { fuel_consumed: 55 }],
        prediction_period: { start_date: '2026-01-01', end_date: '2026-01-03' },
      });
      expect(Object.keys(result).sort()).toEqual(
        [
          'confidence_interval',
          'consumption_breakdown',
          'cost_estimation',
          'efficiency_metrics',
          'predicted_consumption',
          'prediction_period',
          'recommendations',
          'vehicle_id',
        ].sort()
      );
      expect(result.vehicle_id).toBe('v1');
      expect(result.predicted_consumption).toBeCloseTo(55 * 2);
    });

    it('emissions fallback uses per-fuel-type factors and EmissionEstimateResponse fields', async () => {
      http.post.mockRejectedValue(new Error('unavailable'));
      const result = await aiClient.estimateEmissions({
        vehicles: [
          { vehicle_id: 'd', fuel_type: 'DIESEL', fuel_consumption_data: [{ date: '2026-01', fuel_consumed: 100 }] },
          { vehicle_id: 'g', fuel_type: 'GASOLINE', fuel_consumption_data: [{ date: '2026-01', fuel_consumed: 100 }] },
          { vehicle_id: 'e', fuel_type: 'ELECTRIC', fuel_consumption_data: [{ date: '2026-01', fuel_consumed: 100 }] },
        ],
        time_period: { start_date: '2026-01-01', end_date: '2026-01-31' },
      });
      expect(Object.keys(result).sort()).toEqual(
        [
          'benchmarks',
          'daily_breakdown',
          'emissions_by_fuel_type',
          'emissions_by_vehicle',
          'estimation_period',
          'reduction_potential',
          'total_emissions',
        ].sort()
      );
      expect(result.total_emissions.CO2).toBeCloseTo(268 + 231);
      expect(result.emissions_by_vehicle.d.CO2).toBeCloseTo(268);
      expect(result.emissions_by_fuel_type.GASOLINE.CO2).toBeCloseTo(231);
      expect(result.emissions_by_vehicle.e.CO2).toBe(0);
    });

    it('computeFallbackEmissions handles empty input', () => {
      expect(computeFallbackEmissions({}).total_emissions).toEqual({ CO2: 0, NOx: 0, PM: 0 });
    });
  });
});
