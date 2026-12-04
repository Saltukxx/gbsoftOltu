import express, { Response } from 'express';
import { body, query, param, validationResult } from 'express-validator';
import { Prisma, Shift, ShiftSlot, ShiftStatus } from '@prisma/client';
import { asyncHandler, createAppError } from '@/middleware/errorHandler';
import { requireSupervisorOrAbove, AuthenticatedRequest } from '@/middleware/auth';
import { sanitizeShiftInput } from '@/middleware/sanitization';
import { logger } from '@/services/logger';
import { aiClient, ShiftGenerateResponse } from '@/services/aiClient';
import { io } from '@/app';
import prisma from '@/db';
import {
  validateShift,
  normalizeDay,
  dayKey,
  isoWeekRange,
  isoWeekStart,
  getSystemConstraints,
  DEFAULT_CONSTRAINTS,
} from '@/services/shiftValidation';

const router: express.Router = express.Router();

const DAY_MS = 24 * 60 * 60 * 1000;
const HOURS_PER_SHIFT = 8;

const shiftInclude = {
  employee: {
    include: {
      user: {
        select: { firstName: true, lastName: true },
      },
    },
  },
} satisfies Prisma.ShiftInclude;

type Tx = Prisma.TransactionClient;

/** Serialize a shift for API / websocket: `day` as YYYY-MM-DD. */
function serializeShift<T extends { day: Date }>(shift: T): Omit<T, 'day'> & { day: string } {
  return { ...shift, day: dayKey(shift.day) };
}

/** ISO-8601 week label (YYYY-Www) of a date. */
function isoWeekLabel(date: Date): string {
  const monday = isoWeekRange(date).start;
  const thursday = new Date(monday.getTime() + 3 * DAY_MS);
  const isoYear = thursday.getUTCFullYear();
  const week = Math.round((monday.getTime() - isoWeekStart(isoYear, 1).getTime()) / (7 * DAY_MS)) + 1;
  return `${isoYear}-W${String(week).padStart(2, '0')}`;
}

async function recordHistory(
  tx: Tx | typeof prisma,
  shift: Shift,
  action: 'CREATE' | 'UPDATE' | 'DELETE',
  changedBy?: string,
  withPrevious: boolean = action !== 'CREATE'
) {
  await tx.shiftHistory.create({
    data: {
      shiftId: shift.id,
      employeeId: shift.employeeId,
      day: shift.day,
      slot: shift.slot,
      status: shift.status,
      efficiencyScore: shift.efficiencyScore,
      notes: shift.notes,
      action,
      changedBy,
      ...(withPrevious
        ? {
            previousData: {
              employeeId: shift.employeeId,
              day: shift.day.toISOString(),
              slot: shift.slot,
              status: shift.status,
              efficiencyScore: shift.efficiencyScore,
              notes: shift.notes,
            },
          }
        : {}),
    },
  });
}

/** Map a Prisma employee to the ai-service EmployeeInput schema (C1). */
function toAiEmployee(employee: {
  id: string;
  skills: Prisma.JsonValue;
  performanceScore: number;
  maxHoursPerWeek: number;
  availability: Prisma.JsonValue;
  user: { firstName: string; lastName: string };
}) {
  const availability: Record<string, string[]> = {};
  const raw = employee.availability;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [dayName, slots] of Object.entries(raw)) {
      if (Array.isArray(slots)) {
        availability[dayName.toLowerCase()] = slots.map(s => String(s).toLowerCase());
      }
    }
  }
  return {
    id: employee.id,
    name: `${employee.user.firstName} ${employee.user.lastName}`,
    skills: Array.isArray(employee.skills) ? employee.skills.map(s => String(s)) : [],
    performance_score: employee.performanceScore,
    max_hours_per_week: employee.maxHoursPerWeek,
    availability, // {} = available for all slots
  };
}

// Get shifts for a specific week or date range
router.get('/', [
  query('week').optional().custom((value) => {
    // Accept both YYYY-Wnn and YYYY-MM-DD formats
    if (/^\d{4}-W\d{2}$/.test(value) || /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return true;
    }
    throw new Error('Week must be in YYYY-Wnn or YYYY-MM-DD format');
  }),
  query('startDate').optional().isISO8601().withMessage('startDate must be in ISO8601 format (YYYY-MM-DD)'),
  query('endDate').optional().isISO8601().withMessage('endDate must be in ISO8601 format (YYYY-MM-DD)'),
], asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  const { week, startDate: startDateParam, endDate: endDateParam } = req.query;
  // All days are UTC midnight; endDate is inclusive (query uses lt endDate + 1 day)
  let startDate: Date, endDate: Date;

  if (startDateParam && endDateParam) {
    startDate = normalizeDay(startDateParam as string);
    endDate = normalizeDay(endDateParam as string);
  } else if (week) {
    const weekStr = week as string;
    if (weekStr.includes('-W')) {
      const [year, weekNum] = weekStr.split('-W');
      const w = parseInt(weekNum, 10);
      if (w < 1 || w > 53) {
        return res.status(400).json({ success: false, error: 'Invalid ISO week number' });
      }
      startDate = isoWeekStart(parseInt(year, 10), w);
    } else {
      startDate = isoWeekRange(normalizeDay(weekStr)).start;
    }
    endDate = new Date(startDate.getTime() + 6 * DAY_MS);
  } else {
    startDate = isoWeekRange(new Date()).start;
    endDate = new Date(startDate.getTime() + 6 * DAY_MS);
  }

  const shifts = await prisma.shift.findMany({
    where: {
      deletedAt: null,
      day: {
        gte: startDate,
        lt: new Date(endDate.getTime() + DAY_MS),
      },
    },
    include: {
      employee: {
        include: {
          user: {
            select: { firstName: true, lastName: true, email: true },
          },
        },
      },
    },
    orderBy: [{ day: 'asc' }, { slot: 'asc' }],
  });

  // Get all employees for the planner (for drag-drop assignment)
  const employees = await prisma.employee.findMany({
    where: {
      deletedAt: null,
      isActive: true,
      user: { isActive: true },
    },
    include: {
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
        },
      },
    },
    orderBy: [
      { user: { firstName: 'asc' } },
      { user: { lastName: 'asc' } },
    ],
  });

  const slots = [
    { code: 'MORNING', label: 'Sabah', timeRange: '08:00-16:00', startTime: '08:00', endTime: '16:00' },
    { code: 'AFTERNOON', label: 'Öğleden Sonra', timeRange: '16:00-00:00', startTime: '16:00', endTime: '00:00' },
    { code: 'NIGHT', label: 'Gece', timeRange: '00:00-08:00', startTime: '00:00', endTime: '08:00' },
  ];

  res.json({
    success: true,
    data: {
      shifts: shifts.map(serializeShift),
      employees: employees.map(emp => ({
        id: emp.id,
        userId: emp.userId,
        employeeNumber: emp.employeeNumber,
        department: emp.department,
        position: emp.position,
        skills: emp.skills,
        performanceScore: emp.performanceScore,
        maxHoursPerWeek: emp.maxHoursPerWeek,
        availability: emp.availability,
        user: emp.user,
      })),
      slots,
      period: {
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        week: (week as string) || isoWeekLabel(startDate),
      },
    },
  });
}));

// Generate AI-optimized shifts
router.post('/generate', requireSupervisorOrAbove, [
  body('employees').isArray(),
  body('employees.*').isUUID(),
  body('constraints').optional().isObject(),
  body('period.start_date').isISO8601(),
  body('period.end_date').isISO8601(),
], asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  const { employees: employeeIds, constraints = {}, period, optimize_for = 'efficiency' } = req.body;
  const periodStart = normalizeDay(period.start_date);
  const periodEnd = normalizeDay(period.end_date);
  if (periodEnd < periodStart) {
    return res.status(400).json({ success: false, error: 'period.end_date must be >= period.start_date' });
  }

  // Empty list = all active employees
  const dbEmployees = await prisma.employee.findMany({
    where: {
      deletedAt: null,
      isActive: true,
      user: { isActive: true },
      ...(employeeIds.length > 0 ? { id: { in: employeeIds } } : {}),
    },
    include: { user: { select: { firstName: true, lastName: true } } },
  });

  if (employeeIds.length > 0 && dbEmployees.length !== new Set(employeeIds).size) {
    const found = new Set(dbEmployees.map(e => e.id));
    const missing = employeeIds.filter((id: string) => !found.has(id));
    throw createAppError(`Employee(s) not found or inactive: ${missing.join(', ')}`, 404);
  }
  if (dbEmployees.length === 0) {
    throw createAppError('No active employees available for shift generation', 400);
  }

  // Constraints: snake_case (AI schema) or legacy camelCase from the client, else system defaults
  const system = await getSystemConstraints();
  const num = (...vals: unknown[]) => {
    for (const v of vals) {
      const n = Number(v);
      if (v !== undefined && v !== null && v !== '' && Number.isFinite(n)) return n;
    }
    return undefined;
  };
  const aiConstraints = {
    max_hours_per_week:
      num(constraints.max_hours_per_week, constraints.maxHoursPerWeek, constraints.maxHoursPerEmployee, system.maxHoursPerWeek) ??
      DEFAULT_CONSTRAINTS.maxHoursPerWeek,
    min_rest_hours:
      num(constraints.min_rest_hours, constraints.minRestHours, constraints.minRestBetweenShifts, system.minRestHours) ??
      DEFAULT_CONSTRAINTS.minRestHours,
    max_consecutive_days:
      num(constraints.max_consecutive_days, constraints.maxConsecutiveDays, system.maxConsecutiveDays) ??
      DEFAULT_CONSTRAINTS.maxConsecutiveDays,
    ...(constraints.required_skills ? { required_skills: constraints.required_skills } : {}),
  };

  const aiRequest = {
    employees: dbEmployees.map(toAiEmployee),
    constraints: aiConstraints,
    period: { start_date: dayKey(periodStart), end_date: dayKey(periodEnd) },
    optimize_for,
  };

  logger.info(`Generating shifts for ${dbEmployees.length} employees`, {
    userId: req.user?.id,
    period: aiRequest.period,
  });

  let aiResult: ShiftGenerateResponse;
  try {
    aiResult = await aiClient.generateShiftPlan(aiRequest);
  } catch (error) {
    logger.error('Failed to generate shifts (AI service):', { message: (error as Error)?.message });
    return res.status(503).json({
      success: false,
      error: 'AI servisi şu anda kullanılamıyor',
      code: 'AI_SERVICE_UNAVAILABLE',
    });
  }

  const validIds = new Set(dbEmployees.map(e => e.id));
  const schedule = (aiResult.schedule || []).filter(
    a => validIds.has(a.employee_id) && Object.values(ShiftSlot).includes(a.slot as ShiftSlot)
  );

  // Persist atomically. Upsert revives soft-deleted rows under @@unique([employeeId, day, slot]).
  const createdShifts = await prisma.$transaction(async (tx) => {
    const results = [];
    for (const assignment of schedule) {
      const day = normalizeDay(assignment.day);
      const slot = assignment.slot as ShiftSlot;
      const key = { employeeId_day_slot: { employeeId: assignment.employee_id, day, slot } };
      const existing = await tx.shift.findUnique({ where: key });
      if (existing) {
        await recordHistory(tx, existing, 'UPDATE', req.user?.id);
      }
      const shift = await tx.shift.upsert({
        where: key,
        update: {
          status: ShiftStatus.SCHEDULED,
          efficiencyScore: assignment.confidence,
          deletedAt: null,
        },
        create: {
          employeeId: assignment.employee_id,
          day,
          slot,
          status: ShiftStatus.SCHEDULED,
          efficiencyScore: assignment.confidence,
          notes: `Generated by AI - ${optimize_for} optimization`,
        },
        include: shiftInclude,
      });
      if (!existing) {
        await recordHistory(tx, shift, 'CREATE', req.user?.id);
      }
      results.push(shift);
    }
    return results;
  }, { timeout: 60_000, maxWait: 10_000 });

  await prisma.auditLog.create({
    data: {
      userId: req.user!.id,
      action: 'SHIFT_GENERATION',
      resource: 'shifts',
      details: {
        employeeCount: dbEmployees.length,
        period: aiRequest.period,
        optimize_for,
        efficiency: aiResult.metrics?.efficiency_score ?? null,
        shiftsCreated: createdShifts.length,
      },
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    },
  });

  // Per-employee breakdown; hours limit checked per ISO week
  const employeeBreakdown = new Map<string, {
    id: string;
    name: string;
    shiftCount: number;
    totalHours: number;
    slots: { morning: number; afternoon: number; night: number };
    weekendShifts: number;
    violations: string[];
    hoursByWeek: Record<string, number>;
  }>();

  for (const shift of createdShifts) {
    const empId = shift.employeeId;
    if (!employeeBreakdown.has(empId)) {
      employeeBreakdown.set(empId, {
        id: empId,
        name: `${shift.employee.user.firstName} ${shift.employee.user.lastName}`,
        shiftCount: 0,
        totalHours: 0,
        slots: { morning: 0, afternoon: 0, night: 0 },
        weekendShifts: 0,
        violations: [],
        hoursByWeek: {},
      });
    }
    const empData = employeeBreakdown.get(empId)!;
    empData.shiftCount++;
    empData.totalHours += HOURS_PER_SHIFT;
    const wk = isoWeekLabel(shift.day);
    empData.hoursByWeek[wk] = (empData.hoursByWeek[wk] || 0) + HOURS_PER_SHIFT;
    if (shift.slot === ShiftSlot.MORNING) empData.slots.morning++;
    else if (shift.slot === ShiftSlot.AFTERNOON) empData.slots.afternoon++;
    else empData.slots.night++;
    const dow = shift.day.getUTCDay();
    if (dow === 0 || dow === 6) empData.weekendShifts++;
  }

  employeeBreakdown.forEach((empData) => {
    for (const [wk, hours] of Object.entries(empData.hoursByWeek)) {
      if (hours > aiConstraints.max_hours_per_week) {
        empData.violations.push(`Exceeds max hours in ${wk}: ${hours}h > ${aiConstraints.max_hours_per_week}h`);
      }
    }
  });

  const employeeBreakdownArray = Array.from(employeeBreakdown.values())
    .map(({ hoursByWeek, ...rest }) => rest)
    .sort((a, b) => a.name.localeCompare(b.name));

  const serialized = createdShifts.map(serializeShift);

  io.to('shifts:updates').emit('shift:bulk-updated', {
    type: 'shifts_generated',
    shifts: serialized,
    metadata: aiResult.metrics,
    generatedBy: req.user!.id,
    timestamp: new Date().toISOString(),
  });

  res.status(201).json({
    success: true,
    message: 'Shifts generated successfully',
    data: {
      shifts: serialized,
      metrics: aiResult.metrics,
      violations: aiResult.violations || [],
      recommendations: aiResult.recommendations || [],
      employeeBreakdown: employeeBreakdownArray,
    },
    metadata: {
      generatedBy: req.user?.id,
      generatedAt: new Date().toISOString(),
      employeeCount: dbEmployees.length,
      totalShifts: createdShifts.length,
    },
  });
}));

// Update a specific shift (mounted for both PATCH and PUT)
const updateShiftValidators = [
  param('id').isUUID(),
  body('status').optional().isIn(Object.values(ShiftStatus)),
  body('efficiencyScore').optional().isFloat({ min: 0, max: 1 }),
  body('notes').optional({ nullable: true }).isString(),
  body('employeeId').optional().isUUID().withMessage('Invalid employee ID format'),
  body('day').optional().isISO8601().withMessage('Day must be in ISO8601 format (YYYY-MM-DD)'),
  body('slot').optional().isIn(Object.values(ShiftSlot)).withMessage(`Slot must be one of: ${Object.values(ShiftSlot).join(', ')}`),
];

const updateShiftHandler = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  const { id } = req.params;
  const updates = req.body;

  const shift = await prisma.shift.findFirst({ where: { id, deletedAt: null } });
  if (!shift) {
    throw createAppError('Shift not found', 404);
  }

  const updateData: Prisma.ShiftUncheckedUpdateInput = {};
  if (updates.status) updateData.status = updates.status;
  if (updates.efficiencyScore !== undefined) updateData.efficiencyScore = updates.efficiencyScore;
  if (updates.notes !== undefined) updateData.notes = updates.notes;

  const target = {
    employeeId: (updates.employeeId as string) || shift.employeeId,
    day: updates.day ? normalizeDay(updates.day) : normalizeDay(shift.day),
    slot: (updates.slot as ShiftSlot) || shift.slot,
  };
  const placementChanged =
    target.employeeId !== shift.employeeId ||
    dayKey(target.day) !== dayKey(shift.day) ||
    target.slot !== shift.slot;

  let warnings: unknown[] = [];
  if (placementChanged) {
    const validation = await validateShift({ ...target, excludeShiftId: id });
    const blocking = validation.violations.filter(v => v.severity === 'ERROR');
    if (blocking.length > 0) {
      return res.status(409).json({
        success: false,
        error: 'Vardiya kısıtlamaları ihlal edildi',
        code: 'SHIFT_CONSTRAINT_VIOLATION',
        violations: validation.violations,
        warnings: validation.warnings,
      });
    }
    warnings = [...validation.warnings, ...validation.violations.filter(v => v.severity !== 'ERROR')];
    updateData.employeeId = target.employeeId;
    updateData.day = target.day;
    updateData.slot = target.slot;
  }

  const updatedShift = await prisma.$transaction(async (tx) => {
    if (placementChanged) {
      // A soft-deleted row may still occupy the target (employeeId, day, slot) unique key.
      // It is dead data, so remove it to make room for the moved shift.
      await tx.shift.deleteMany({
        where: {
          employeeId: target.employeeId,
          day: target.day,
          slot: target.slot,
          deletedAt: { not: null },
        },
      });
    }
    await recordHistory(tx, shift, 'UPDATE', req.user?.id);
    return tx.shift.update({ where: { id }, data: updateData, include: shiftInclude });
  });

  const transformedShift = serializeShift(updatedShift);

  io.to('shifts:updates').emit('shift:updated', {
    type: 'shift_updated',
    shift: transformedShift,
    updatedBy: req.user!.id,
    timestamp: new Date().toISOString(),
  });

  logger.info(`Shift updated: ${id}`, { userId: req.user?.id, fields: Object.keys(updateData) });

  res.json({
    success: true,
    message: 'Shift updated successfully',
    data: transformedShift,
    warnings,
  });
});

router.patch('/:id', requireSupervisorOrAbove, sanitizeShiftInput, updateShiftValidators, updateShiftHandler);
router.put('/:id', requireSupervisorOrAbove, sanitizeShiftInput, updateShiftValidators, updateShiftHandler);

// Validate shift constraints without saving
router.post('/validate', requireSupervisorOrAbove, [
  body('employeeId').isUUID().withMessage('Invalid employee ID format'),
  body('day').isISO8601().withMessage('Day must be in ISO8601 format (YYYY-MM-DD)'),
  body('slot').isIn(Object.values(ShiftSlot)).withMessage(`Slot must be one of: ${Object.values(ShiftSlot).join(', ')}`),
  body('excludeShiftId').optional().isUUID().withMessage('Invalid exclude shift ID format'),
  body('constraints').optional().isObject().withMessage('Constraints must be an object'),
], asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  const { employeeId, day, slot, excludeShiftId, constraints } = req.body;
  const result = await validateShift({ employeeId, day, slot, excludeShiftId }, constraints);

  res.json({
    success: true,
    isValid: result.isValid,
    violations: result.violations,
    warnings: result.warnings,
  });
}));

// Bulk delete shifts
router.post('/bulk-delete', requireSupervisorOrAbove, [
  body('shiftIds').isArray({ min: 1 }).withMessage('At least one shift ID is required'),
  body('shiftIds.*').isUUID().withMessage('Invalid shift ID format'),
], asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  const { shiftIds } = req.body;

  const shifts = await prisma.shift.findMany({
    where: { id: { in: shiftIds }, deletedAt: null },
  });

  if (shifts.length === 0) {
    throw createAppError('No valid shifts found to delete', 404);
  }

  const result = await prisma.$transaction(async (tx) => {
    for (const shift of shifts) {
      await recordHistory(tx, shift, 'DELETE', req.user?.id);
    }
    return tx.shift.updateMany({
      where: { id: { in: shifts.map(s => s.id) } },
      data: { deletedAt: new Date() },
    });
  });

  logger.info(`Bulk deleted ${result.count} shifts`, {
    userId: req.user?.id,
    shiftIds: shifts.map(s => s.id),
  });

  io.to('shifts:updates').emit('shift:bulk-deleted', {
    type: 'shifts_bulk_deleted',
    shiftIds: shifts.map(s => s.id),
    deletedBy: req.user!.id,
    timestamp: new Date().toISOString(),
  });

  res.json({
    success: true,
    message: `Successfully deleted ${result.count} shift(s)`,
    deletedCount: result.count,
  });
}));

// Bulk update shifts (status / score / notes only; placement changes go through PATCH /:id)
router.post('/bulk-update', requireSupervisorOrAbove, sanitizeShiftInput, [
  body('shiftIds').isArray({ min: 1 }).withMessage('At least one shift ID is required'),
  body('shiftIds.*').isUUID().withMessage('Invalid shift ID format'),
  body('updates').isObject().withMessage('Updates must be an object'),
  body('updates.status').optional().isIn(Object.values(ShiftStatus)),
  body('updates.efficiencyScore').optional().isFloat({ min: 0, max: 1 }),
  body('updates.notes').optional({ nullable: true }).isString(),
], asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  const { shiftIds, updates } = req.body;

  const shifts = await prisma.shift.findMany({
    where: { id: { in: shiftIds }, deletedAt: null },
  });

  if (shifts.length === 0) {
    throw createAppError('No valid shifts found to update', 404);
  }

  const updateData: Prisma.ShiftUpdateManyMutationInput = {};
  if (updates.status) updateData.status = updates.status;
  if (updates.efficiencyScore !== undefined) updateData.efficiencyScore = updates.efficiencyScore;
  if (updates.notes !== undefined) updateData.notes = updates.notes;

  const result = await prisma.$transaction(async (tx) => {
    for (const shift of shifts) {
      await recordHistory(tx, shift, 'UPDATE', req.user?.id);
    }
    return tx.shift.updateMany({
      where: { id: { in: shifts.map(s => s.id) } },
      data: updateData,
    });
  });

  const updatedShifts = await prisma.shift.findMany({
    where: { id: { in: shifts.map(s => s.id) } },
    include: shiftInclude,
  });
  const serialized = updatedShifts.map(serializeShift);

  logger.info(`Bulk updated ${result.count} shifts`, {
    userId: req.user?.id,
    shiftIds: shifts.map(s => s.id),
  });

  io.to('shifts:updates').emit('shift:bulk-updated', {
    type: 'shifts_bulk_updated',
    shifts: serialized,
    updatedBy: req.user!.id,
    timestamp: new Date().toISOString(),
  });

  res.json({
    success: true,
    message: `Successfully updated ${result.count} shift(s)`,
    updatedCount: result.count,
    shifts: serialized,
  });
}));

// Copy week shifts
router.post('/copy-week', requireSupervisorOrAbove, [
  body('sourceWeek').isISO8601().withMessage('Source week must be in ISO8601 format (YYYY-MM-DD)'),
  body('targetWeek').isISO8601().withMessage('Target week must be in ISO8601 format (YYYY-MM-DD)'),
  body('overwrite').optional().isBoolean().withMessage('Overwrite must be a boolean'),
], asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  const { sourceWeek, targetWeek } = req.body;
  const overwrite = req.body.overwrite === true || req.body.overwrite === 'true';

  const source = isoWeekRange(normalizeDay(sourceWeek));
  const target = isoWeekRange(normalizeDay(targetWeek));
  if (source.start.getTime() === target.start.getTime()) {
    throw createAppError('Source and target week must differ', 400);
  }
  const dayOffsetMs = target.start.getTime() - source.start.getTime();

  const sourceShifts = await prisma.shift.findMany({
    where: {
      day: { gte: source.start, lt: source.end },
      deletedAt: null,
    },
  });

  if (sourceShifts.length === 0) {
    throw createAppError('No shifts found in source week', 404);
  }

  const existingTarget = await prisma.shift.findMany({
    where: {
      day: { gte: target.start, lt: target.end },
      deletedAt: null,
    },
  });

  if (!overwrite && existingTarget.length > 0) {
    throw createAppError(
      `Target week already has ${existingTarget.length} shift(s). Use overwrite=true to replace them.`,
      409
    );
  }

  const createdShifts = await prisma.$transaction(async (tx) => {
    if (existingTarget.length > 0) {
      for (const shift of existingTarget) {
        await recordHistory(tx, shift, 'DELETE', req.user?.id);
      }
      await tx.shift.updateMany({
        where: { id: { in: existingTarget.map(s => s.id) } },
        data: { deletedAt: new Date() },
      });
    }

    const results = [];
    for (const sourceShift of sourceShifts) {
      const newDay = new Date(normalizeDay(sourceShift.day).getTime() + dayOffsetMs);
      const notes = sourceShift.notes
        ? `Copied from ${dayKey(sourceShift.day)}: ${sourceShift.notes}`
        : `Copied from ${dayKey(sourceShift.day)}`;
      // Upsert: a soft-deleted row (e.g. just removed above) may hold the unique key; revive it.
      const shift = await tx.shift.upsert({
        where: {
          employeeId_day_slot: { employeeId: sourceShift.employeeId, day: newDay, slot: sourceShift.slot },
        },
        update: {
          status: ShiftStatus.SCHEDULED,
          efficiencyScore: sourceShift.efficiencyScore,
          notes,
          deletedAt: null,
        },
        create: {
          employeeId: sourceShift.employeeId,
          day: newDay,
          slot: sourceShift.slot,
          status: ShiftStatus.SCHEDULED,
          efficiencyScore: sourceShift.efficiencyScore,
          notes,
        },
        include: shiftInclude,
      });
      await recordHistory(tx, shift, 'CREATE', req.user?.id, false);
      results.push(shift);
    }
    return results;
  }, { timeout: 60_000, maxWait: 10_000 });

  logger.info(`Copied ${createdShifts.length} shifts from week ${sourceWeek} to ${targetWeek}`, {
    userId: req.user?.id,
    sourceWeek: source.start.toISOString(),
    targetWeek: target.start.toISOString(),
  });

  const serialized = createdShifts.map(serializeShift);

  io.to('shifts:updates').emit('shift:bulk-updated', {
    type: 'shifts_copied',
    shifts: serialized,
    copiedBy: req.user!.id,
    timestamp: new Date().toISOString(),
  });

  res.json({
    success: true,
    message: `Successfully copied ${createdShifts.length} shift(s) from source week to target week`,
    copiedCount: createdShifts.length,
    shifts: serialized,
  });
}));

// Delete a shift (soft delete)
router.delete('/:id', requireSupervisorOrAbove, [
  param('id').isUUID(),
], asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  const { id } = req.params;

  const shift = await prisma.shift.findFirst({ where: { id, deletedAt: null } });
  if (!shift) {
    throw createAppError('Shift not found', 404);
  }

  await prisma.$transaction(async (tx) => {
    await recordHistory(tx, shift, 'DELETE', req.user?.id);
    await tx.shift.update({ where: { id }, data: { deletedAt: new Date() } });
  });

  logger.info(`Shift deleted: ${id}`, { userId: req.user?.id });

  io.to('shifts:updates').emit('shift:bulk-deleted', {
    type: 'shifts_bulk_deleted',
    shiftIds: [id],
    deletedBy: req.user!.id,
    timestamp: new Date().toISOString(),
  });

  res.json({
    success: true,
    message: 'Shift deleted successfully',
  });
}));

export default router;
