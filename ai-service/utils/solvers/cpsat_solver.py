"""
Shift assignment solver built on OR-Tools CP-SAT.

Model (contract C1):
- One boolean per (employee, slot) the employee is eligible for
  (available that day/slot and, if the slot requires skills, has ANY of them).
- Coverage is soft: each slot gets at most `required_employees` people and the
  objective maximises covered positions first (lexicographic via a big weight).
- Hard: hours per ISO week (Mon-Sun) <= min(employee cap, global cap);
  minimum rest between ANY two assignments of the same employee, including
  slots on the same date; maximum consecutive working days.
- Secondary objective: performance preference and fairness (absolute deviation
  from the mean number of shifts and night shifts per employee), weighted by
  `optimize_for`.
"""
import os
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from typing import Dict, List, Optional, Tuple

from ortools.sat.python import cp_model

from schemas.shifts import EmployeeInput, ShiftConstraint, ShiftSlot
from utils.logger import logger

SHIFT_HOURS = 8
# Start hour of each slot on its calendar date: NIGHT 00-08, MORNING 08-16, AFTERNOON 16-24.
SLOT_START_HOUR = {ShiftSlot.NIGHT: 0, ShiftSlot.MORNING: 8, ShiftSlot.AFTERNOON: 16}

DEFAULT_MAX_SECONDS = 20.0
MAX_SECONDS_CAP = 60.0

# Weights per optimisation target: (performance weight, fairness weight).
# There is no wage data in the request, so "cost" cannot minimise money; it uses
# a neutral balance of performance and fairness.
OBJECTIVE_WEIGHTS = {
    "efficiency": (3, 1),
    "fairness": (1, 10),
    "cost": (1, 1),
}


def solver_max_seconds() -> float:
    raw = os.getenv("SHIFT_SOLVER_MAX_SECONDS")
    try:
        value = float(raw) if raw else DEFAULT_MAX_SECONDS
    except ValueError:
        value = DEFAULT_MAX_SECONDS
    return max(0.1, min(value, MAX_SECONDS_CAP))


def slot_start_hour(day: date, slot: ShiftSlot, origin: date) -> int:
    """Absolute start hour of a slot, counted from midnight of `origin`."""
    return (day - origin).days * 24 + SLOT_START_HOUR[slot]


def iso_week_key(day: date) -> Tuple[int, int]:
    iso = day.isocalendar()
    return iso[0], iso[1]


def is_available(employee: EmployeeInput, day: date, slot: ShiftSlot) -> bool:
    """Empty availability means available for every slot."""
    if not employee.availability:
        return True
    availability = {k.lower(): [s.lower() for s in v] for k, v in employee.availability.items()}
    day_name = day.strftime("%A").lower()
    return slot.value.lower() in availability.get(day_name, [])


def has_required_skill(employee: EmployeeInput, required: Optional[List[str]]) -> bool:
    """A slot's required skills are satisfied by ANY one of them."""
    if not required:
        return True
    return bool({s.lower() for s in required} & {s.lower() for s in employee.skills})


def weekly_hour_cap(employee: EmployeeInput, constraints: ShiftConstraint) -> int:
    return min(employee.max_hours_per_week, constraints.max_hours_per_week)


@dataclass
class SolveResult:
    # (employee index, slot index) pairs
    assignments: List[Tuple[int, int]]
    status: str
    wall_time: float


class CpSatShiftSolver:
    def solve(
        self,
        employees: List[EmployeeInput],
        time_slots: List[Dict],
        constraints: ShiftConstraint,
        optimize_for: str = "efficiency",
        max_seconds: Optional[float] = None,
    ) -> SolveResult:
        if not employees or not time_slots:
            return SolveResult([], "EMPTY", 0.0)

        model = cp_model.CpModel()
        origin = min(s["date"] for s in time_slots)
        x: Dict[Tuple[int, int], cp_model.IntVar] = {}
        by_slot: Dict[int, List] = defaultdict(list)
        by_emp: Dict[int, List[int]] = defaultdict(list)

        for e, employee in enumerate(employees):
            if weekly_hour_cap(employee, constraints) < SHIFT_HOURS:
                continue
            for s, slot in enumerate(time_slots):
                if not is_available(employee, slot["date"], slot["slot"]):
                    continue
                if not has_required_skill(employee, slot.get("required_skills")):
                    continue
                var = model.NewBoolVar(f"x_{e}_{s}")
                x[(e, s)] = var
                by_slot[s].append(var)
                by_emp[e].append(s)

        # Soft coverage: at most the required number of people per slot.
        for s, variables in by_slot.items():
            model.Add(sum(variables) <= time_slots[s]["required_employees"])

        starts = [slot_start_hour(sl["date"], sl["slot"], origin) for sl in time_slots]
        min_rest = constraints.min_rest_hours
        max_consecutive = constraints.max_consecutive_days

        for e, slots in by_emp.items():
            employee = employees[e]
            # Hours per ISO week.
            cap = weekly_hour_cap(employee, constraints)
            weeks: Dict[Tuple[int, int], List] = defaultdict(list)
            for s in slots:
                weeks[iso_week_key(time_slots[s]["date"])].append(x[(e, s)])
            for variables in weeks.values():
                if len(variables) * SHIFT_HOURS > cap:
                    model.Add(sum(variables) * SHIFT_HOURS <= cap)

            # Rest between any two assignments (incl. the same date).
            ordered = sorted(slots, key=lambda s: starts[s])
            for i, s1 in enumerate(ordered):
                for s2 in ordered[i + 1:]:
                    gap = starts[s2] - (starts[s1] + SHIFT_HOURS)
                    if gap >= min_rest:
                        break
                    model.AddBoolOr([x[(e, s1)].Not(), x[(e, s2)].Not()])

            # Max consecutive working days (0 = no limit).
            if max_consecutive > 0:
                day_vars: Dict[date, List] = defaultdict(list)
                for s in slots:
                    day_vars[time_slots[s]["date"]].append(x[(e, s)])
                all_days = sorted({sl["date"] for sl in time_slots})
                worked = []
                for d in all_days:
                    if day_vars.get(d):
                        w = model.NewBoolVar(f"w_{e}_{d.isoformat()}")
                        for var in day_vars[d]:
                            model.AddImplication(var, w)
                        worked.append(w)
                    else:
                        worked.append(0)
                window = max_consecutive + 1
                for start in range(0, len(all_days) - window + 1):
                    terms = [w for w in worked[start:start + window] if not isinstance(w, int)]
                    if len(terms) > max_consecutive:
                        model.Add(sum(terms) <= max_consecutive)

        # Objective.
        perf_weight, fair_weight = OBJECTIVE_WEIGHTS.get(optimize_for, OBJECTIVE_WEIGHTS["efficiency"])
        positions = sum(sl["required_employees"] for sl in time_slots)
        coverage = sum(x.values())

        perf_terms = sum(int(round(employees[e].performance_score)) * var for (e, _), var in x.items())

        # Fairness: sum over employees of |n * count_e - total| (i.e. n times the
        # absolute deviation from the mean), for all shifts and for night shifts.
        active = list(by_emp.keys())
        n = len(active)
        fairness_penalty = 0
        if n > 1:
            groups = (
                {e: [x[(e, s)] for s in by_emp[e]] for e in active},
                {e: [x[(e, s)] for s in by_emp[e] if time_slots[s]["slot"] == ShiftSlot.NIGHT] for e in active},
            )
            deviations = []
            for g, counts in enumerate(groups):
                total = sum(v for vs in counts.values() for v in vs)
                for e in active:
                    d = model.NewIntVar(0, n * positions, f"dev_{g}_{e}")
                    model.Add(d >= n * sum(counts[e]) - total)
                    model.Add(d >= total - n * sum(counts[e]))
                    deviations.append(d)
            fairness_penalty = sum(deviations)

        # Scale so one shift of imbalance per employee (~n units) is comparable to
        # a performance gap of 100 points; coverage dominates everything.
        perf_scale = max(n, 1)
        secondary_bound = (
            perf_weight * perf_scale * 100 * positions + fair_weight * 100 * 2 * 2 * n * positions
        )
        coverage_weight = secondary_bound + 1
        model.Maximize(
            coverage_weight * coverage
            + perf_weight * perf_scale * perf_terms
            - fair_weight * 100 * fairness_penalty
        )

        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = max_seconds if max_seconds is not None else solver_max_seconds()
        solver.parameters.num_search_workers = 8
        status = solver.Solve(model)
        status_name = solver.StatusName(status)

        if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            # Coverage is soft so the empty plan is always feasible; this only
            # happens when no solution was found before the time limit.
            logger.warning("CP-SAT returned %s; returning empty plan", status_name)
            return SolveResult([], status_name, solver.WallTime())

        chosen = [key for key, var in x.items() if solver.BooleanValue(var)]
        logger.info(
            "CP-SAT %s in %.2fs: %d/%d positions covered",
            status_name, solver.WallTime(), len(chosen), positions,
        )
        return SolveResult(chosen, status_name, solver.WallTime())
