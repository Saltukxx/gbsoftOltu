import asyncio
import statistics
import time
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional

from schemas.shifts import (
    EmployeeInput,
    OptimizationMetrics,
    ShiftAnalyzeResponse,
    ShiftAssignment,
    ShiftConstraint,
    ShiftGenerateResponse,
    ShiftSlot,
)
from utils.logger import logger
from utils.solvers.cpsat_solver import (
    SHIFT_HOURS,
    CpSatShiftSolver,
    has_required_skill,
    iso_week_key,
    slot_start_hour,
    weekly_hour_cap,
)

SLOT_ORDER = [ShiftSlot.NIGHT, ShiftSlot.MORNING, ShiftSlot.AFTERNOON]
MAX_LISTED_UNCOVERED = 20


def _parse_day(value: str) -> date:
    text = value.strip().replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(text).date()
    except ValueError:
        return date.fromisoformat(text[:10])


class ShiftOptimizer:
    """Builds the slot list, runs the CP-SAT solver and reports metrics/violations."""

    def __init__(self) -> None:
        self.solver = CpSatShiftSolver()

    async def optimize_shifts(
        self,
        employees: List[EmployeeInput],
        constraints: ShiftConstraint,
        period: Dict[str, str],
        optimize_for: str = "efficiency",
    ) -> ShiftGenerateResponse:
        start_ts = time.perf_counter()
        time_slots = self._create_time_slots(period, constraints)

        loop = asyncio.get_running_loop()
        result = await loop.run_in_executor(
            None, self.solver.solve, employees, time_slots, constraints, optimize_for
        )

        schedule = self._to_assignments(result.assignments, employees, time_slots, constraints)
        positions = sum(s["required_employees"] for s in time_slots)
        uncovered = self._uncovered_slots(schedule, time_slots)
        uncovered_count = sum(missing for _, missing in uncovered)

        violations: List[str] = []
        if uncovered_count:
            listed = ", ".join(
                f"{s['date'].isoformat()} {s['slot'].value}" + (f" (x{m})" if m > 1 else "")
                for s, m in uncovered[:MAX_LISTED_UNCOVERED]
            )
            more = len(uncovered) - MAX_LISTED_UNCOVERED
            violations.append(
                f"{uncovered_count} of {positions} shift position(s) could not be covered: {listed}"
                + (f" and {more} more slot(s)" if more > 0 else "")
            )
        # Defensive: the solver enforces these, so this list should be empty.
        violations.extend(check_hard_constraints(schedule, employees, constraints))

        metrics = self._calculate_metrics(
            schedule, employees, constraints, positions, uncovered_count, time.perf_counter() - start_ts
        )
        recommendations = self._generate_recommendations(schedule, constraints, optimize_for, uncovered_count)

        logger.info(
            "Shift optimization (%s) status=%s coverage=%.1f%% in %.2fs",
            optimize_for, result.status, metrics.coverage_percentage, metrics.optimization_time_seconds,
        )
        return ShiftGenerateResponse(
            schedule=schedule,
            metrics=metrics,
            violations=violations,
            recommendations=recommendations,
        )

    def _create_time_slots(self, period: Dict[str, str], constraints: ShiftConstraint) -> List[Dict[str, Any]]:
        if "start_date" not in period or "end_date" not in period:
            raise ValueError("period must contain start_date and end_date")
        start = _parse_day(period["start_date"])
        end = _parse_day(period["end_date"])
        if end < start:
            raise ValueError("period.end_date must not be before period.start_date")
        if (end - start).days > 92:
            raise ValueError("period must not be longer than 93 days")

        required_skills = {k.lower(): v for k, v in (constraints.required_skills or {}).items()}
        req = constraints.required_employees
        slots = []
        day = start
        while day <= end:
            for slot in SLOT_ORDER:
                key = slot.value.lower()
                if isinstance(req, dict):
                    needed = {k.lower(): v for k, v in req.items()}.get(key, 1)
                elif isinstance(req, int):
                    needed = req
                else:
                    needed = 1
                if needed <= 0:
                    continue
                slots.append({
                    "date": day,
                    "slot": slot,
                    "required_employees": needed,
                    "required_skills": required_skills.get(key) or None,
                })
            day += timedelta(days=1)
        return slots

    def _to_assignments(
        self,
        chosen: List[tuple],
        employees: List[EmployeeInput],
        time_slots: List[Dict[str, Any]],
        constraints: ShiftConstraint,
    ) -> List[ShiftAssignment]:
        week_hours: Dict[tuple, int] = defaultdict(int)
        for e, s in chosen:
            week_hours[(e, iso_week_key(time_slots[s]["date"]))] += SHIFT_HOURS

        schedule = []
        for e, s in sorted(chosen, key=lambda k: (time_slots[k[1]]["date"], SLOT_ORDER.index(time_slots[k[1]]["slot"]), k[0])):
            employee = employees[e]
            slot = time_slots[s]
            hours = week_hours[(e, iso_week_key(slot["date"]))]
            schedule.append(
                ShiftAssignment(
                    employee_id=employee.id,
                    employee_name=employee.name,
                    day=slot["date"].isoformat(),
                    slot=slot["slot"],
                    confidence=assignment_confidence(employee, slot.get("required_skills"), hours, constraints),
                    required_skills=slot.get("required_skills"),
                )
            )
        return schedule

    @staticmethod
    def _uncovered_slots(schedule: List[ShiftAssignment], time_slots: List[Dict[str, Any]]):
        filled: Dict[tuple, int] = defaultdict(int)
        for a in schedule:
            filled[(a.day, a.slot)] += 1
        out = []
        for s in time_slots:
            missing = s["required_employees"] - filled[(s["date"].isoformat(), s["slot"])]
            if missing > 0:
                out.append((s, missing))
        return out

    def _calculate_metrics(
        self,
        schedule: List[ShiftAssignment],
        employees: List[EmployeeInput],
        constraints: ShiftConstraint,
        positions: int,
        uncovered_count: int,
        runtime: float,
    ) -> OptimizationMetrics:
        coverage = 100.0 * (positions - uncovered_count) / positions if positions else 100.0
        fairness = fairness_score(schedule, employees)
        return OptimizationMetrics(
            efficiency_score=round(coverage / 100, 3),
            fairness_score=round(fairness, 3),
            constraint_violations=uncovered_count,
            coverage_percentage=round(coverage, 2),
            total_hours_assigned=len(schedule) * SHIFT_HOURS,
            optimization_time_seconds=round(runtime, 2),
        )

    def _generate_recommendations(
        self,
        schedule: List[ShiftAssignment],
        constraints: ShiftConstraint,
        optimize_for: str,
        uncovered_count: int,
    ) -> List[str]:
        recommendations = [
            f"Saha ekipleri için {constraints.min_rest_hours} saatlik dinlenme penceresini koruyun",
        ]
        if uncovered_count:
            recommendations.append(
                f"{uncovered_count} vardiya pozisyonu doldurulamadı; ek personel veya müsaitlik güncellemesi gerekli"
            )
        if optimize_for == "fairness":
            recommendations.append("Düşük saat alan çalışanları bir sonraki haftada önceliklendirin")
        if constraints.required_skills:
            recommendations.append("Kritik beceriler için sertifika yenilemelerini takip edin")

        weekend = [s for s in schedule if date.fromisoformat(s.day).weekday() >= 5]
        if not weekend:
            recommendations.append("Hafta sonu vardiyaları için yedek ekip planlayın")
        else:
            counts = _count_by(weekend)
            if max(counts.values()) - min(counts.values()) > 2:
                recommendations.append(
                    f"Hafta sonu vardiyaları dengesiz dağıtılmış (en fazla: {max(counts.values())}, "
                    f"en az: {min(counts.values())}). Rotasyon politikası uygulanmalı."
                )
        nights = [s for s in schedule if s.slot == ShiftSlot.NIGHT]
        if nights:
            counts = _count_by(nights)
            if max(counts.values()) - min(counts.values()) > 3:
                recommendations.append(
                    f"Gece vardiyaları dengesiz dağıtılmış (en fazla: {max(counts.values())}, "
                    f"en az: {min(counts.values())}). Adil rotasyon için gözden geçirin."
                )
        return recommendations

    async def analyze_schedule(
        self,
        current_schedule: List[Dict[str, Any]],
        employees: List[EmployeeInput],
        constraints: ShiftConstraint,
    ) -> ShiftAnalyzeResponse:
        """Deterministic analysis of a given schedule against the constraints."""
        try:
            assignments = [
                ShiftAssignment(
                    employee_id=str(item["employee_id"]),
                    employee_name=str(item.get("employee_name", item["employee_id"])),
                    day=_parse_day(str(item["day"])).isoformat(),
                    slot=ShiftSlot(str(item["slot"]).upper()),
                    confidence=1.0,
                )
                for item in current_schedule
            ]
        except (KeyError, ValueError) as exc:
            raise ValueError(f"Invalid schedule entry: {exc}") from exc

        violations = check_hard_constraints(assignments, employees, constraints)
        hours = _count_by(assignments)
        analysis = {
            "total_shifts": len(assignments),
            "total_hours": len(assignments) * SHIFT_HOURS,
            "unique_employees": len(hours),
            "shifts_per_employee": hours,
            "night_shifts_per_employee": _count_by([a for a in assignments if a.slot == ShiftSlot.NIGHT]),
            "constraint_violations": violations,
            "fairness_score": round(fairness_score(assignments, employees), 3),
        }
        recommendations = self._generate_recommendations(assignments, constraints, "efficiency", 0)
        if violations:
            recommendations.insert(0, f"{len(violations)} kısıt ihlali düzeltilmeli")
        efficiency = 1.0 - min(1.0, len(violations) / max(1, len(assignments)))
        return ShiftAnalyzeResponse(
            analysis=analysis,
            recommendations=recommendations,
            efficiency_score=round(efficiency, 3),
            potential_improvements={"violations_to_fix": len(violations)},
        )

    def validate_constraints(self, constraints: Dict[str, Any]) -> Dict[str, Any]:
        warnings: List[str] = []
        errors: List[str] = []
        max_hours = constraints.get("max_hours_per_week", 40)
        if max_hours > 60:
            warnings.append("Max weekly hours exceeds recommended 60h limit")
        if max_hours < 24:
            warnings.append("Low max hours may lead to understaffing")
        min_rest = constraints.get("min_rest_hours", 12)
        if min_rest < 8:
            errors.append("Min rest must be at least 8h")
        return {
            "valid": not errors,
            "warnings": warnings,
            "errors": errors,
            "recommendations": ["Align constraints with labor regulations"],
        }


def _count_by(assignments: List[ShiftAssignment]) -> Dict[str, int]:
    counts: Dict[str, int] = defaultdict(int)
    for a in assignments:
        counts[a.employee_id] += 1
    return dict(counts)


def assignment_confidence(
    employee: EmployeeInput,
    required_skills: Optional[List[str]],
    week_hours: int,
    constraints: ShiftConstraint,
) -> float:
    """Performance 40%, skill match (any-of) 30%, weekly load 20%, availability 10%."""
    performance_factor = 0.4 + (employee.performance_score / 100.0) * 0.6
    skill_factor = 1.0 if has_required_skill(employee, required_skills) else 0.6
    utilization = week_hours / max(weekly_hour_cap(employee, constraints), 1)
    if utilization <= 0.75:
        load_factor = 1.0
    elif utilization <= 0.9:
        load_factor = 0.85
    elif utilization <= 1.0:
        load_factor = 0.7
    else:
        load_factor = 0.5
    confidence = performance_factor * 0.4 + skill_factor * 0.3 + load_factor * 0.2 + 0.1
    return round(max(0.0, min(1.0, confidence)), 2)


def fairness_score(schedule: List[ShiftAssignment], employees: List[EmployeeInput]) -> float:
    """1 - normalised spread of shifts (70%) and night shifts (30%) across employees."""
    if len(employees) < 2 or not schedule:
        return 1.0
    totals = _count_by(schedule)
    nights = _count_by([a for a in schedule if a.slot == ShiftSlot.NIGHT])

    def balance(counts: Dict[str, int]) -> float:
        values = [counts.get(e.id, 0) for e in employees]
        mean = sum(values) / len(values)
        if mean == 0:
            return 1.0
        return max(0.0, 1.0 - statistics.pstdev(values) / mean)

    return max(0.0, min(1.0, 0.7 * balance(totals) + 0.3 * balance(nights)))


def check_hard_constraints(
    schedule: List[ShiftAssignment],
    employees: List[EmployeeInput],
    constraints: ShiftConstraint,
) -> List[str]:
    """Verify per-ISO-week hours, rest between all pairs, consecutive days and double booking."""
    violations: List[str] = []
    emp_map = {e.id: e for e in employees}
    grouped: Dict[str, List[ShiftAssignment]] = defaultdict(list)
    for a in schedule:
        grouped[a.employee_id].append(a)

    for emp_id, items in grouped.items():
        employee = emp_map.get(emp_id)
        name = employee.name if employee else emp_id
        cap = weekly_hour_cap(employee, constraints) if employee else constraints.max_hours_per_week
        days = [date.fromisoformat(a.day) for a in items]
        origin = min(days)

        weeks: Dict[tuple, int] = defaultdict(int)
        for d in days:
            weeks[iso_week_key(d)] += SHIFT_HOURS
        for (year, week), hours in sorted(weeks.items()):
            if hours > cap:
                violations.append(f"Employee {name} exceeds weekly limit in {year}-W{week:02d} ({hours}h > {cap}h)")

        starts = sorted(
            (slot_start_hour(date.fromisoformat(a.day), a.slot, origin), a) for a in items
        )
        for (s1, a1), (s2, a2) in zip(starts, starts[1:]):
            if s1 == s2:
                violations.append(f"Employee {name} is double-booked on {a1.day} {a1.slot.value}")
                continue
            rest = s2 - (s1 + SHIFT_HOURS)
            if rest < constraints.min_rest_hours:
                violations.append(
                    f"Employee {name} has only {rest}h rest between {a1.day} {a1.slot.value} and {a2.day} {a2.slot.value}"
                )

        if constraints.max_consecutive_days > 0:
            worked = sorted(set(days))
            run = 1
            for prev, cur in zip(worked, worked[1:]):
                run = run + 1 if (cur - prev).days == 1 else 1
                if run == constraints.max_consecutive_days + 1:
                    violations.append(
                        f"Employee {name} works more than {constraints.max_consecutive_days} consecutive days (until {cur.isoformat()})"
                    )
    return violations
