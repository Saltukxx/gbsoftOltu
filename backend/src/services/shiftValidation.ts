import { ShiftSlot, ShiftStatus } from '@prisma/client';
import prisma from '@/db';
import { logger } from '@/services/logger';

export interface ShiftValidationInput {
  employeeId: string;
  day: string | Date; // YYYY-MM-DD (or ISO / Date); normalized to UTC midnight
  slot: ShiftSlot;
  status?: ShiftStatus;
  excludeShiftId?: string; // For updates, exclude the current shift from checks
}

export interface ValidationResult {
  isValid: boolean;
  violations: Violation[];
  warnings: Warning[];
}

export interface Violation {
  type: 'CONFLICT' | 'REST_HOURS' | 'MAX_HOURS' | 'AVAILABILITY' | 'DUPLICATE';
  message: string;
  severity: 'ERROR' | 'WARNING';
  details?: any;
}

export interface Warning {
  type: string;
  message: string;
  details?: any;
}

/** A shift reduced to what the checks need. `day` is UTC midnight. */
export interface ShiftLike {
  id?: string;
  day: Date;
  slot: ShiftSlot;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const HOURS_PER_SHIFT = 8;

/**
 * Shift slots as absolute intervals relative to the shift's calendar day d (UTC):
 * NIGHT d 00-08, MORNING d 08-16, AFTERNOON d 16-24. NIGHT of d+1 directly follows AFTERNOON of d.
 */
export const SHIFT_TIMES: Record<ShiftSlot, { start: number; end: number }> = {
  NIGHT: { start: 0, end: 8 },
  MORNING: { start: 8, end: 16 },
  AFTERNOON: { start: 16, end: 24 },
};

// Keys stored in shift_constraints (seed writes the same snake_case keys)
export const CONSTRAINT_KEYS = {
  minRestHours: 'min_rest_hours',
  maxHoursPerWeek: 'max_hours_per_week',
  maxConsecutiveDays: 'max_consecutive_days',
} as const;

export const DEFAULT_CONSTRAINTS = {
  minRestHours: 12,
  maxHoursPerWeek: 40,
  maxConsecutiveDays: 6,
};

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/**
 * Normalize a date input to UTC midnight of its calendar date.
 * 'YYYY-MM-DD...' strings use their literal date part (independent of timezone offset).
 */
export function normalizeDay(input: string | Date): Date {
  if (typeof input === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(input);
    if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    input = new Date(input);
  }
  return new Date(Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate()));
}

export function dayKey(d: Date): string {
  return normalizeDay(d).toISOString().slice(0, 10);
}

/** Absolute [start, end) interval in ms of a shift. */
export function slotInterval(day: Date, slot: ShiftSlot): { start: number; end: number } {
  const base = normalizeDay(day).getTime();
  const t = SHIFT_TIMES[slot];
  return { start: base + t.start * HOUR_MS, end: base + t.end * HOUR_MS };
}

/** Monday 00:00 UTC .. next Monday 00:00 UTC (exclusive) of the ISO week containing `day`. */
export function isoWeekRange(day: Date): { start: Date; end: Date } {
  const d = normalizeDay(day);
  const dow = d.getUTCDay(); // 0 = Sunday
  const daysSinceMonday = (dow + 6) % 7;
  const start = new Date(d.getTime() - daysSinceMonday * DAY_MS);
  return { start, end: new Date(start.getTime() + 7 * DAY_MS) };
}

/** Monday (UTC midnight) of ISO-8601 week `week` of ISO year `year`. */
export function isoWeekStart(year: number, week: number): Date {
  // Jan 4th is always in ISO week 1
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const week1Monday = isoWeekRange(jan4).start;
  return new Date(week1Monday.getTime() + (week - 1) * 7 * DAY_MS);
}

/**
 * Minimum gap in hours between the candidate shift and each existing shift (both directions).
 * Returns the offending shifts whose gap is below minRestHours (overlaps count as negative gaps).
 */
export function findRestViolations(
  candidate: ShiftLike,
  existing: ShiftLike[],
  minRestHours: number
): Array<{ shift: ShiftLike; restHours: number }> {
  const c = slotInterval(candidate.day, candidate.slot);
  const out: Array<{ shift: ShiftLike; restHours: number }> = [];
  for (const s of existing) {
    const o = slotInterval(s.day, s.slot);
    if (o.start === c.start && o.end === c.end) continue; // same slot handled as DUPLICATE
    const gapMs = o.start >= c.end ? o.start - c.end : c.start - o.end;
    const restHours = gapMs / HOUR_MS;
    if (restHours < minRestHours) out.push({ shift: s, restHours });
  }
  return out;
}

/** Hours already scheduled in the candidate's ISO week (excluding the candidate itself). */
export function weeklyHours(candidateDay: Date, existing: ShiftLike[]): number {
  const { start, end } = isoWeekRange(candidateDay);
  return existing.filter(s => s.day >= start && s.day < end).length * HOURS_PER_SHIFT;
}

/** Length of the run of consecutive worked days that includes the candidate day (looks both ways). */
export function consecutiveDaysWith(candidateDay: Date, existing: ShiftLike[]): number {
  const days = new Set(existing.map(s => dayKey(s.day)));
  const base = normalizeDay(candidateDay).getTime();
  let count = 1;
  for (let i = 1; days.has(dayKey(new Date(base - i * DAY_MS))); i++) count++;
  for (let i = 1; days.has(dayKey(new Date(base + i * DAY_MS))); i++) count++;
  return count;
}

/** Empty availability ({}), null, or a day without an entry means available. */
export function isAvailable(availability: unknown, day: Date, slot: ShiftSlot): boolean {
  if (!availability || typeof availability !== 'object' || Array.isArray(availability)) return true;
  const dayName = DAY_NAMES[normalizeDay(day).getUTCDay()];
  const slots = (availability as Record<string, unknown>)[dayName];
  if (!Array.isArray(slots)) return true;
  return slots.map(s => String(s).toLowerCase()).includes(slot.toLowerCase());
}

/**
 * Pure validation core (no DB): used by validateShift and unit tests.
 */
export function evaluateShift(
  candidate: ShiftLike,
  existing: ShiftLike[],
  limits: { minRestHours: number; maxHoursPerWeek: number; maxConsecutiveDays: number },
  employee?: { availability?: unknown; isActive?: boolean } | null
): ValidationResult {
  const violations: Violation[] = [];
  const warnings: Warning[] = [];
  const cDay = normalizeDay(candidate.day);

  const duplicate = existing.find(s => dayKey(s.day) === dayKey(cDay) && s.slot === candidate.slot);
  if (duplicate) {
    violations.push({
      type: 'DUPLICATE',
      message: 'Employee already has a shift assigned for this time slot',
      severity: 'ERROR',
      details: { existingShiftId: duplicate.id },
    });
  }

  const rest = findRestViolations({ day: cDay, slot: candidate.slot }, existing, limits.minRestHours);
  if (rest.length > 0) {
    const worst = rest.reduce((a, b) => (b.restHours < a.restHours ? b : a));
    violations.push({
      type: 'REST_HOURS',
      message: `Insufficient rest hours: ${worst.restHours}h between shifts (minimum: ${limits.minRestHours}h)`,
      severity: 'ERROR',
      details: {
        conflictingShift: worst.shift.id,
        conflictingDay: dayKey(worst.shift.day),
        conflictingSlot: worst.shift.slot,
        restHours: worst.restHours,
        minRestHours: limits.minRestHours,
      },
    });
  }

  const currentHours = weeklyHours(cDay, existing);
  const newTotalHours = currentHours + HOURS_PER_SHIFT;
  if (newTotalHours > limits.maxHoursPerWeek) {
    violations.push({
      type: 'MAX_HOURS',
      message: `Weekly hours limit would be exceeded: ${newTotalHours}h > ${limits.maxHoursPerWeek}h`,
      severity: 'ERROR',
      details: { currentHours, newTotalHours, maxHoursPerWeek: limits.maxHoursPerWeek },
    });
  } else if (newTotalHours > limits.maxHoursPerWeek * 0.9) {
    warnings.push({
      type: 'MAX_HOURS',
      message: `Approaching weekly hours limit: ${newTotalHours}h / ${limits.maxHoursPerWeek}h`,
      details: { currentHours, newTotalHours, maxHoursPerWeek: limits.maxHoursPerWeek },
    });
  }

  if (employee === null) {
    violations.push({ type: 'AVAILABILITY', message: 'Employee not found', severity: 'ERROR' });
  } else if (employee) {
    if (employee.isActive === false) {
      warnings.push({ type: 'AVAILABILITY', message: 'Employee is not active' });
    }
    if (!isAvailable(employee.availability, cDay, candidate.slot)) {
      warnings.push({
        type: 'AVAILABILITY',
        message: `Employee is not available for ${candidate.slot} shift on ${DAY_NAMES[cDay.getUTCDay()]}`,
        details: { day: DAY_NAMES[cDay.getUTCDay()], slot: candidate.slot },
      });
    }
  }

  const consecutive = consecutiveDaysWith(cDay, existing);
  if (consecutive > limits.maxConsecutiveDays) {
    warnings.push({
      type: 'CONSECUTIVE_DAYS',
      message: `Employee would have ${consecutive} consecutive days of shifts (maximum: ${limits.maxConsecutiveDays})`,
      details: { consecutiveDays: consecutive, maxConsecutiveDays: limits.maxConsecutiveDays },
    });
  }

  return {
    isValid: violations.every(v => v.severity !== 'ERROR'),
    violations,
    warnings,
  };
}

/**
 * Validates a shift against system constraints without saving to database
 */
export async function validateShift(
  input: ShiftValidationInput,
  constraints?: {
    minRestHours?: number;
    maxHoursPerWeek?: number;
    maxConsecutiveDays?: number;
  }
): Promise<ValidationResult> {
  try {
    const cDay = normalizeDay(input.day);
    if (isNaN(cDay.getTime())) {
      return {
        isValid: false,
        violations: [{ type: 'CONFLICT', message: 'Invalid date format', severity: 'ERROR' }],
        warnings: [],
      };
    }

    const system = await getSystemConstraints();
    const limits = {
      minRestHours: constraints?.minRestHours ?? system.minRestHours ?? DEFAULT_CONSTRAINTS.minRestHours,
      maxHoursPerWeek: constraints?.maxHoursPerWeek ?? system.maxHoursPerWeek ?? DEFAULT_CONSTRAINTS.maxHoursPerWeek,
      maxConsecutiveDays:
        constraints?.maxConsecutiveDays ?? system.maxConsecutiveDays ?? DEFAULT_CONSTRAINTS.maxConsecutiveDays,
    };

    // One query covering everything the checks need: the ISO week, the rest window (d-1..d+1)
    // and the consecutive-days window in both directions.
    const week = isoWeekRange(cDay);
    const span = (limits.maxConsecutiveDays + 1) * DAY_MS;
    const from = new Date(Math.min(week.start.getTime(), cDay.getTime() - span));
    const to = new Date(Math.max(week.end.getTime(), cDay.getTime() + span + DAY_MS));

    const [rows, employee] = await Promise.all([
      prisma.shift.findMany({
        where: {
          employeeId: input.employeeId,
          day: { gte: from, lt: to },
          deletedAt: null,
          status: { not: ShiftStatus.CANCELLED },
          ...(input.excludeShiftId ? { id: { not: input.excludeShiftId } } : {}),
        },
        select: { id: true, day: true, slot: true },
      }),
      prisma.employee.findUnique({
        where: { id: input.employeeId },
        select: { availability: true, isActive: true, maxHoursPerWeek: true },
      }),
    ]);

    if (employee?.maxHoursPerWeek && !constraints?.maxHoursPerWeek) {
      limits.maxHoursPerWeek = Math.min(limits.maxHoursPerWeek, employee.maxHoursPerWeek);
    }

    return evaluateShift(
      { day: cDay, slot: input.slot },
      rows.map(r => ({ id: r.id, day: normalizeDay(r.day), slot: r.slot })),
      limits,
      employee
    );
  } catch (error) {
    logger.error('Error validating shift:', error);
    return {
      isValid: false,
      violations: [{
        type: 'CONFLICT',
        message: 'An error occurred during validation',
        severity: 'ERROR',
        details: { error: error instanceof Error ? error.message : 'Unknown error' },
      }],
      warnings: [],
    };
  }
}

/**
 * Read constraints from shift_constraints (snake_case keys, see CONSTRAINT_KEYS).
 */
export async function getSystemConstraints(): Promise<{
  minRestHours?: number;
  maxHoursPerWeek?: number;
  maxConsecutiveDays?: number;
}> {
  try {
    const rows = await prisma.shiftConstraint.findMany({
      where: { key: { in: Object.values(CONSTRAINT_KEYS) } },
    });
    const result: { minRestHours?: number; maxHoursPerWeek?: number; maxConsecutiveDays?: number } = {};
    for (const row of rows) {
      const n = Number(row.value as any);
      if (!Number.isFinite(n)) continue;
      if (row.key === CONSTRAINT_KEYS.minRestHours) result.minRestHours = n;
      else if (row.key === CONSTRAINT_KEYS.maxHoursPerWeek) result.maxHoursPerWeek = n;
      else if (row.key === CONSTRAINT_KEYS.maxConsecutiveDays) result.maxConsecutiveDays = n;
    }
    return result;
  } catch (error) {
    logger.error('Error fetching system constraints:', error);
    return {};
  }
}
