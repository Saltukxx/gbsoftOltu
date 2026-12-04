jest.mock('@/db', () => ({ __esModule: true, default: {} }));

import { ShiftSlot } from '@prisma/client';
import {
  normalizeDay,
  isoWeekRange,
  isoWeekStart,
  findRestViolations,
  weeklyHours,
  consecutiveDaysWith,
  isAvailable,
  evaluateShift,
  ShiftLike,
} from '@/services/shiftValidation';

const d = (s: string) => normalizeDay(s);
const shift = (day: string, slot: ShiftSlot, id = `${day}-${slot}`): ShiftLike => ({ id, day: d(day), slot });
const limits = { minRestHours: 12, maxHoursPerWeek: 40, maxConsecutiveDays: 6 };

describe('shiftValidation', () => {
  describe('dates', () => {
    it('normalizes to UTC midnight using the literal date', () => {
      expect(normalizeDay('2026-03-04T23:30:00+03:00').toISOString()).toBe('2026-03-04T00:00:00.000Z');
      expect(normalizeDay('2026-03-04').toISOString()).toBe('2026-03-04T00:00:00.000Z');
    });

    it('ISO week starts on Monday, including for Sundays', () => {
      expect(isoWeekRange(d('2026-03-08')).start.toISOString().slice(0, 10)).toBe('2026-03-02'); // Sunday
      expect(isoWeekRange(d('2026-03-02')).start.toISOString().slice(0, 10)).toBe('2026-03-02'); // Monday
    });

    it('computes ISO-8601 week starts', () => {
      expect(isoWeekStart(2026, 1).toISOString().slice(0, 10)).toBe('2025-12-29');
      expect(isoWeekStart(2021, 1).toISOString().slice(0, 10)).toBe('2021-01-04');
      expect(isoWeekStart(2020, 53).toISOString().slice(0, 10)).toBe('2020-12-28');
    });
  });

  describe('rest hours (absolute intervals, both directions)', () => {
    it('AFTERNOON d followed by NIGHT d+1 has 0h rest', () => {
      const v = findRestViolations(shift('2026-03-05', ShiftSlot.NIGHT), [shift('2026-03-04', ShiftSlot.AFTERNOON)], 12);
      expect(v).toHaveLength(1);
      expect(v[0].restHours).toBe(0);
    });

    it('NIGHT d and AFTERNOON d (same date) have 8h rest', () => {
      const v = findRestViolations(shift('2026-03-04', ShiftSlot.NIGHT), [shift('2026-03-04', ShiftSlot.AFTERNOON)], 12);
      expect(v[0].restHours).toBe(8);
    });

    it('checks later shifts too (candidate before an existing shift)', () => {
      const v = findRestViolations(shift('2026-03-04', ShiftSlot.AFTERNOON), [shift('2026-03-05', ShiftSlot.MORNING)], 12);
      expect(v[0].restHours).toBe(8);
    });

    it('MORNING on consecutive days has 16h rest (ok)', () => {
      expect(findRestViolations(shift('2026-03-05', ShiftSlot.MORNING), [shift('2026-03-04', ShiftSlot.MORNING)], 12)).toHaveLength(0);
    });
  });

  describe('weekly hours and consecutive days', () => {
    it('counts only shifts in the same ISO week', () => {
      const existing = [
        shift('2026-03-01', ShiftSlot.MORNING), // previous week (Sunday)
        shift('2026-03-02', ShiftSlot.MORNING),
        shift('2026-03-03', ShiftSlot.MORNING),
      ];
      expect(weeklyHours(d('2026-03-04'), existing)).toBe(16);
    });

    it('counts consecutive days in both directions', () => {
      const existing = ['2026-03-02', '2026-03-03', '2026-03-05', '2026-03-06'].map(x => shift(x, ShiftSlot.MORNING));
      expect(consecutiveDaysWith(d('2026-03-04'), existing)).toBe(5);
    });
  });

  it('empty availability means available for all slots', () => {
    expect(isAvailable({}, d('2026-03-04'), ShiftSlot.NIGHT)).toBe(true);
    expect(isAvailable({ wednesday: ['morning'] }, d('2026-03-04'), ShiftSlot.NIGHT)).toBe(false);
    expect(isAvailable({ wednesday: ['morning'] }, d('2026-03-04'), ShiftSlot.MORNING)).toBe(true);
  });

  describe('evaluateShift', () => {
    it('rejects duplicates and rest violations as ERROR', () => {
      const r = evaluateShift(shift('2026-03-05', ShiftSlot.NIGHT), [
        shift('2026-03-05', ShiftSlot.NIGHT, 'dup'),
        shift('2026-03-04', ShiftSlot.AFTERNOON),
      ], limits, { availability: {}, isActive: true });
      expect(r.isValid).toBe(false);
      expect(r.violations.map(v => v.type).sort()).toEqual(['DUPLICATE', 'REST_HOURS']);
    });

    it('rejects exceeding the weekly limit', () => {
      const week = ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06'].map(x => shift(x, ShiftSlot.MORNING));
      const r = evaluateShift(shift('2026-03-07', ShiftSlot.MORNING), week, limits, { availability: {} });
      expect(r.isValid).toBe(false);
      expect(r.violations[0].type).toBe('MAX_HOURS');
    });

    it('accepts a valid shift and reports availability as a warning only', () => {
      const r = evaluateShift(shift('2026-03-04', ShiftSlot.MORNING), [], limits, { availability: { wednesday: ['night'] } });
      expect(r.isValid).toBe(true);
      expect(r.warnings.map(w => w.type)).toContain('AVAILABILITY');
    });
  });
});
