import axios, { AxiosInstance } from 'axios';
import { logger } from '@/services/logger';

/**
 * Emission factors in kg per liter of fuel burned (tailpipe, direct emissions).
 * CO2: diesel 2.68 kg/L, gasoline 2.31 kg/L (standard IPCC/DEFRA values).
 * HYBRID vehicles burn gasoline, so the gasoline factor is applied to the liters
 * actually consumed. ELECTRIC vehicles have no direct emissions.
 */
export const EMISSION_FACTORS_KG_PER_L: Record<string, { CO2: number; NOx: number; PM: number }> = {
  DIESEL: { CO2: 2.68, NOx: 0.02, PM: 0.001 },
  GASOLINE: { CO2: 2.31, NOx: 0.01, PM: 0.0002 },
  HYBRID: { CO2: 2.31, NOx: 0.01, PM: 0.0002 },
  ELECTRIC: { CO2: 0, NOx: 0, PM: 0 },
};

/** Timeouts (ms) per operation. Shift generation runs a solver and may take up to ~60s. */
export const AI_TIMEOUTS = {
  generateShifts: 90_000,
  default: 30_000,
  health: 5_000,
};

export class AIServiceUnavailableError extends Error {
  code = 'AI_SERVICE_UNAVAILABLE';
  constructor(operationName: string, public cause?: unknown) {
    super(`AI service unavailable for ${operationName}`);
    this.name = 'AIServiceUnavailableError';
  }
}

// ---- Response types (mirror ai-service/schemas/*.py field-for-field) ----

export interface ShiftAssignment {
  employee_id: string;
  employee_name: string;
  day: string;
  slot: 'MORNING' | 'AFTERNOON' | 'NIGHT';
  confidence: number;
  required_skills?: string[] | null;
}

export interface ShiftGenerateResponse {
  schedule: ShiftAssignment[];
  metrics: {
    efficiency_score: number;
    fairness_score: number;
    constraint_violations: number;
    coverage_percentage: number;
    total_hours_assigned: number;
    optimization_time_seconds: number;
  };
  violations: string[];
  recommendations: string[];
  alternative_solutions?: Record<string, unknown>[] | null;
}

export interface FuelPredictionResponse {
  vehicle_id: string;
  prediction_period: Record<string, string>;
  predicted_consumption: number;
  consumption_breakdown: Record<string, number>;
  confidence_interval: Record<string, number>;
  efficiency_metrics: Record<string, number>;
  recommendations: string[];
  cost_estimation?: Record<string, number> | null;
}

export interface EmissionEstimateResponse {
  estimation_period: Record<string, string>;
  total_emissions: Record<string, number>;
  emissions_by_vehicle: Record<string, Record<string, number>>;
  emissions_by_fuel_type: Record<string, Record<string, number>>;
  daily_breakdown: Record<string, unknown>[];
  benchmarks: Record<string, number>;
  reduction_potential: Record<string, number>;
}

/**
 * Deterministic emissions estimate from fuel data using EMISSION_FACTORS_KG_PER_L.
 * Shape matches EmissionEstimateResponse so callers can treat it like an AI response.
 */
export function computeFallbackEmissions(request: any): EmissionEstimateResponse {
  const vehicles: any[] = Array.isArray(request?.vehicles) ? request.vehicles : [];
  const total = { CO2: 0, NOx: 0, PM: 0 };
  const byVehicle: Record<string, Record<string, number>> = {};
  const byFuel: Record<string, Record<string, number>> = {};
  const daily: Record<string, number> = {};

  for (const v of vehicles) {
    const fuelType = String(v.fuel_type || 'DIESEL').toUpperCase();
    const factors = EMISSION_FACTORS_KG_PER_L[fuelType] ?? EMISSION_FACTORS_KG_PER_L.DIESEL;
    const data: any[] = Array.isArray(v.fuel_consumption_data) ? v.fuel_consumption_data : [];
    let liters = 0;
    for (const d of data) {
      const l = Number(d?.fuel_consumed) || 0;
      liters += l;
      if (d?.date) daily[String(d.date)] = (daily[String(d.date)] || 0) + l * factors.CO2;
    }
    const e = { CO2: liters * factors.CO2, NOx: liters * factors.NOx, PM: liters * factors.PM };
    byVehicle[String(v.vehicle_id)] = { ...e, fuel_consumed: liters };
    const f = (byFuel[fuelType] = byFuel[fuelType] || { CO2: 0, NOx: 0, PM: 0 });
    f.CO2 += e.CO2;
    f.NOx += e.NOx;
    f.PM += e.PM;
    total.CO2 += e.CO2;
    total.NOx += e.NOx;
    total.PM += e.PM;
  }

  return {
    estimation_period: {
      start_date: String(request?.time_period?.start_date ?? ''),
      end_date: String(request?.time_period?.end_date ?? ''),
    },
    total_emissions: total,
    emissions_by_vehicle: byVehicle,
    emissions_by_fuel_type: byFuel,
    daily_breakdown: Object.entries(daily)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, CO2]) => ({ date, CO2 })),
    benchmarks: {},
    reduction_potential: {},
  };
}

export class AIServiceClient {
  private client: AxiosInstance;
  private baseUrl: string;
  private lastHealthCheck: Date = new Date();
  private healthCheckInterval: number = 30000; // 30 seconds
  private healthTimer: NodeJS.Timeout | null = null;
  // Separate counters: health pings never reset operation failures and vice versa.
  private healthCheckFailures: number = 0;
  private operationFailures: number = 0;
  private lastOperationFailureAt: number = 0;
  private maxFailures: number = 5;
  // After the breaker opens, allow a retry once this cool-down has elapsed (half-open).
  private circuitCooldownMs: number = 30000;

  constructor() {
    this.baseUrl = process.env.AI_SERVICE_URL || 'http://localhost:8000';
    const apiKey = process.env.AI_SERVICE_API_KEY;

    this.client = axios.create({
      baseURL: this.baseUrl,
      timeout: AI_TIMEOUTS.default,
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey && { 'Authorization': `Bearer ${apiKey}` }),
      },
    });

    this.client.interceptors.request.use(
      (config) => {
        logger.debug('AI Service Request:', { method: config.method?.toUpperCase(), url: config.url });
        return config;
      },
      (error) => {
        logger.error('AI Service Request Error:', error);
        return Promise.reject(error);
      }
    );

    this.client.interceptors.response.use(
      (response) => {
        logger.debug('AI Service Response:', { status: response.status, url: response.config.url });
        return response;
      },
      (error) => {
        logger.error('AI Service Error:', {
          status: error.response?.status,
          url: error.config?.url,
          message: error.message,
          data: error.response?.data,
        });
        return Promise.reject(error);
      }
    );
    // Health monitoring starts lazily on first use (see ensureMonitoring) so that
    // importing this module (e.g. in tests) does not leave a timer running.
  }

  private get isHealthy(): boolean {
    if (this.healthCheckFailures >= this.maxFailures) return false;
    if (this.operationFailures >= this.maxFailures) {
      return Date.now() - this.lastOperationFailureAt >= this.circuitCooldownMs;
    }
    return true;
  }

  private ensureMonitoring() {
    if (this.healthTimer || process.env.NODE_ENV === 'test') return;
    this.healthTimer = setInterval(() => {
      this.performHealthCheck().catch(() => undefined);
    }, this.healthCheckInterval);
    this.healthTimer.unref?.();
  }

  stopHealthCheckMonitoring() {
    if (this.healthTimer) {
      clearInterval(this.healthTimer);
      this.healthTimer = null;
    }
  }

  private async performHealthCheck(): Promise<boolean> {
    try {
      await this.client.get('/health', { timeout: AI_TIMEOUTS.health });
      this.healthCheckFailures = 0;
      this.lastHealthCheck = new Date();
      return true;
    } catch (error) {
      this.healthCheckFailures++;
      this.lastHealthCheck = new Date();
      logger.warn('AI Service health check failed', {
        healthCheckFailures: this.healthCheckFailures,
        isHealthy: this.isHealthy,
      });
      return false;
    }
  }

  private async execute<T>(
    operation: () => Promise<T>,
    operationName: string,
    fallback?: () => T
  ): Promise<T> {
    this.ensureMonitoring();

    if (!this.isHealthy) {
      logger.warn(`AI Service is unhealthy, ${operationName} skipped`);
      if (fallback) return fallback();
      throw new AIServiceUnavailableError(operationName);
    }

    try {
      const result = await operation();
      this.operationFailures = 0;
      return result;
    } catch (error: any) {
      this.operationFailures++;
      this.lastOperationFailureAt = Date.now();
      logger.error(`AI Service ${operationName} failed:`, { message: error?.message });
      if (this.operationFailures >= this.maxFailures) {
        logger.error('AI Service circuit opened due to consecutive operation failures');
      }
      if (fallback) {
        logger.info(`Using fallback data for ${operationName}`);
        return fallback();
      }
      throw new AIServiceUnavailableError(operationName, error);
    }
  }

  /**
   * Shift generation has NO fallback: callers must surface AI_SERVICE_UNAVAILABLE (503).
   * Throws AIServiceUnavailableError on failure/timeout.
   */
  async generateShiftPlan(data: any): Promise<ShiftGenerateResponse> {
    return this.execute(
      async () => {
        const response = await this.client.post('/ai/shifts/generate', data, {
          timeout: AI_TIMEOUTS.generateShifts,
        });
        return response.data as ShiftGenerateResponse;
      },
      'shift generation'
    );
  }

  async predictFuelConsumption(data: any): Promise<FuelPredictionResponse> {
    const fallback = (): FuelPredictionResponse => {
      const hist: any[] = Array.isArray(data?.historical_data) ? data.historical_data : [];
      const avgDaily = hist.length
        ? hist.reduce((acc, d) => acc + (Number(d?.fuel_consumed) || 0), 0) / hist.length
        : 0;
      const start = new Date(data?.prediction_period?.start_date);
      const end = new Date(data?.prediction_period?.end_date);
      const periodDays = Math.max(
        1,
        Number.isFinite(end.getTime() - start.getTime())
          ? Math.ceil((end.getTime() - start.getTime()) / 86_400_000)
          : 1
      );
      const predicted = avgDaily * periodDays;
      return {
        vehicle_id: String(data?.vehicle?.id ?? ''),
        prediction_period: {
          start_date: String(data?.prediction_period?.start_date ?? ''),
          end_date: String(data?.prediction_period?.end_date ?? ''),
        },
        predicted_consumption: predicted,
        consumption_breakdown: { daily_average: avgDaily },
        confidence_interval: { lower: predicted * 0.8, upper: predicted * 1.2 },
        efficiency_metrics: {},
        recommendations: ['AI servisi kullanılamadığı için geçmiş ortalama kullanıldı'],
        cost_estimation: null,
      };
    };

    return this.execute(
      async () => {
        const response = await this.client.post('/ai/fuel/predict', data);
        return response.data as FuelPredictionResponse;
      },
      'fuel consumption prediction',
      fallback
    );
  }

  async estimateEmissions(data: any): Promise<EmissionEstimateResponse> {
    return this.execute(
      async () => {
        const response = await this.client.post('/ai/emissions/estimate', data);
        return response.data as EmissionEstimateResponse;
      },
      'emissions estimation',
      () => computeFallbackEmissions(data)
    );
  }

  async checkHealth() {
    return this.performHealthCheck();
  }

  getHealthStatus() {
    return {
      isHealthy: this.isHealthy,
      lastHealthCheck: this.lastHealthCheck,
      consecutiveFailures: this.operationFailures,
      healthCheckFailures: this.healthCheckFailures,
      baseUrl: this.baseUrl,
    };
  }

  resetHealthStatus() {
    this.operationFailures = 0;
    this.healthCheckFailures = 0;
    this.lastOperationFailureAt = 0;
    this.lastHealthCheck = new Date();
    logger.info('AI Service health status reset');
  }
}

export const aiClient = new AIServiceClient();
