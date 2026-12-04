import os
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ.setdefault("SHIFT_SOLVER_MAX_SECONDS", "5")

from fastapi.testclient import TestClient  # noqa: E402

import main  # noqa: E402
from schemas.emissions import EmissionEstimateResponse  # noqa: E402
from schemas.fuel import FuelPredictionResponse  # noqa: E402
from schemas.shifts import ShiftGenerateResponse  # noqa: E402

SLOT_START = {"NIGHT": 0, "MORNING": 8, "AFTERNOON": 16}
API_KEY = "test-key"
AUTH = {"Authorization": f"Bearer {API_KEY}"}


@pytest.fixture(scope="module")
def client():
    os.environ["AI_SERVICE_API_KEY"] = API_KEY
    with TestClient(main.app) as c:
        yield c


def employee(idx, **overrides):
    data = {
        "id": f"e{idx}",
        "name": f"Employee {idx}",
        "skills": ["driving"],
        "performance_score": 4.0,
        "max_hours_per_week": 40,
        "availability": {},
    }
    data.update(overrides)
    return data


def generate(client, employees, constraints=None, start="2026-01-05", end="2026-01-11", optimize_for="efficiency"):
    response = client.post(
        "/ai/shifts/generate",
        headers=AUTH,
        json={
            "employees": employees,
            "constraints": constraints or {"max_hours_per_week": 40, "min_rest_hours": 12, "max_consecutive_days": 6},
            "period": {"start_date": start, "end_date": end},
            "optimize_for": optimize_for,
        },
    )
    assert response.status_code == 200, response.text
    return ShiftGenerateResponse(**response.json())


def assert_hard_constraints(result, constraints, caps):
    by_emp = defaultdict(list)
    for a in result.schedule:
        by_emp[a.employee_id].append(a)
    for emp_id, items in by_emp.items():
        weeks = defaultdict(int)
        for a in items:
            weeks[date.fromisoformat(a.day).isocalendar()[:2]] += 8
        for hours in weeks.values():
            assert hours <= min(caps[emp_id], constraints["max_hours_per_week"])
        origin = min(date.fromisoformat(a.day) for a in items)
        starts = sorted((date.fromisoformat(a.day) - origin).days * 24 + SLOT_START[a.slot.value] for a in items)
        for s1, s2 in zip(starts, starts[1:]):
            assert s2 - (s1 + 8) >= constraints["min_rest_hours"]
        days = sorted({date.fromisoformat(a.day) for a in items})
        run = 1
        for prev, cur in zip(days, days[1:]):
            run = run + 1 if (cur - prev).days == 1 else 1
            assert run <= constraints["max_consecutive_days"]


def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "healthy"


def test_auth_requires_valid_key(client):
    body = {"employees": [], "constraints": {}, "period": {"start_date": "2026-01-05", "end_date": "2026-01-05"}}
    assert client.post("/ai/shifts/generate", json=body).status_code == 401
    assert client.post("/ai/shifts/generate", json=body, headers={"Authorization": "Bearer wrong"}).status_code == 401


def test_auth_dev_bypass_without_header(client, monkeypatch):
    monkeypatch.delenv("AI_SERVICE_API_KEY", raising=False)
    monkeypatch.setenv("ENVIRONMENT", "development")
    r = client.get("/ai/shifts/constraints/validate")
    assert r.status_code == 200
    monkeypatch.setenv("ENVIRONMENT", "production")
    assert client.get("/ai/shifts/constraints/validate").status_code == 503


def test_shifts_constraints_and_coverage(client):
    constraints = {"max_hours_per_week": 40, "min_rest_hours": 12, "max_consecutive_days": 5}
    employees = [employee(i) for i in range(4)]
    employees[3]["max_hours_per_week"] = 16
    result = generate(client, employees, constraints)
    caps = {e["id"]: e["max_hours_per_week"] for e in employees}
    assert_hard_constraints(result, constraints, caps)
    # 21 slots; capacity is plenty (4 people, <=1 shift/day each with 12h rest -> up to 20) - coverage reported consistently
    covered = len(result.schedule)
    assert result.metrics.coverage_percentage == pytest.approx(100 * covered / 21, abs=0.01)
    assert result.metrics.constraint_violations == 21 - covered
    assert result.metrics.total_hours_assigned == covered * 8
    if covered < 21:
        assert any("could not be covered" in v for v in result.violations)
    # every slot is single-staffed
    keys = [(a.day, a.slot) for a in result.schedule]
    assert len(keys) == len(set(keys))


def test_shifts_same_day_rest(client):
    # One employee, one day: NIGHT 00-08 and MORNING 08-16 would have 0h rest.
    constraints = {"max_hours_per_week": 40, "min_rest_hours": 8, "max_consecutive_days": 6}
    result = generate(client, [employee(0)], constraints, start="2026-01-05", end="2026-01-05")
    assert len(result.schedule) == 2  # NIGHT + AFTERNOON (8h rest), never three
    assert {a.slot.value for a in result.schedule} == {"NIGHT", "AFTERNOON"}
    assert result.metrics.constraint_violations == 1
    assert result.metrics.coverage_percentage == pytest.approx(66.67, abs=0.01)


def test_shifts_infeasible_coverage_is_reported_not_error(client):
    # Availability only Monday morning; skills mismatch for night.
    employees = [
        employee(0, availability={"monday": ["morning"]}),
        employee(1, skills=None, performance_score=80),
    ]
    constraints = {
        "max_hours_per_week": 40, "min_rest_hours": 12, "max_consecutive_days": 6,
        "required_skills": {"night": ["medical", "driving"]},
    }
    result = generate(client, employees, constraints, start="2026-01-05", end="2026-01-06")
    for a in result.schedule:
        if a.employee_id == "e0":
            assert (a.day, a.slot.value) == ("2026-01-05", "MORNING")
        if a.slot.value == "NIGHT":
            assert a.employee_id == "e0"  # e1 has no skills
    assert result.metrics.coverage_percentage < 100


def test_shifts_empty_availability_means_all_slots(client):
    result = generate(client, [employee(0, availability={})], start="2026-01-05", end="2026-01-05")
    assert len(result.schedule) >= 1


def test_shifts_three_weeks_weekly_limit(client):
    constraints = {"max_hours_per_week": 24, "min_rest_hours": 12, "max_consecutive_days": 6}
    employees = [employee(i, performance_score=60 + i) for i in range(5)]
    # Wednesday to Tuesday three weeks later spans 4 ISO weeks
    result = generate(client, employees, constraints, start="2026-01-07", end="2026-01-27", optimize_for="fairness")
    caps = {e["id"]: e["max_hours_per_week"] for e in employees}
    assert_hard_constraints(result, constraints, caps)
    assert result.schedule
    counts = defaultdict(int)
    for a in result.schedule:
        counts[a.employee_id] += 1
    assert max(counts.values()) - min(counts.values()) <= 2


def test_shifts_required_employees(client):
    constraints = {"max_hours_per_week": 40, "min_rest_hours": 12, "max_consecutive_days": 6,
                   "required_employees": {"morning": 2, "afternoon": 0, "night": 0}}
    result = generate(client, [employee(i) for i in range(3)], constraints, start="2026-01-05", end="2026-01-05")
    assert len(result.schedule) == 2
    assert all(a.slot.value == "MORNING" for a in result.schedule)
    assert result.metrics.coverage_percentage == 100


def test_fuel_predict(client):
    body = {
        "vehicle": {"id": "v1", "plate_number": "25 ABC 01", "vehicle_type": "AMBULANCE", "fuel_type": "DIESEL",
                    "fuel_capacity": 80, "year": 2018, "model": "X"},
        "historical_data": [
            {"date": "2026-01-01", "fuel_consumed": 20, "distance_traveled": 150, "avg_speed": 40, "route_type": "mixed"},
            {"date": "2026-01-02", "fuel_consumed": 30, "distance_traveled": 210, "avg_speed": None},
        ],
        "prediction_period": {"start_date": "2026-02-01T00:00:00.000Z", "end_date": "2026-02-10T00:00:00.000Z"},
        "external_factors": {"fuel_price_per_liter": 45.0},
    }
    r = client.post("/ai/fuel/predict", json=body, headers=AUTH)
    assert r.status_code == 200, r.text
    data = FuelPredictionResponse(**r.json())
    assert data.predicted_consumption == pytest.approx(25 * 10)
    assert len(data.consumption_breakdown) == 10
    assert sum(data.consumption_breakdown.values()) == pytest.approx(data.predicted_consumption, rel=1e-3)
    assert data.confidence_interval["lower"] <= data.predicted_consumption <= data.confidence_interval["upper"]

    # No history and an unusual vehicle type still works (model/heuristic path).
    body["historical_data"] = []
    body["vehicle"]["vehicle_type"] = "MOTORCYCLE"
    r = client.post("/ai/fuel/predict", json=body, headers=AUTH)
    assert r.status_code == 200, r.text
    assert FuelPredictionResponse(**r.json()).predicted_consumption > 0


def test_emissions_estimate(client):
    body = {
        "vehicles": [
            {"vehicle_id": "v1", "vehicle_type": "TRUCK", "fuel_type": "DIESEL", "engine_year": 2015,
             "fuel_consumption_data": [{"date": "2026-01", "fuel_consumed": 310, "distance_traveled": 3000}]},
            {"vehicle_id": "v2", "vehicle_type": "FIRE_TRUCK", "fuel_type": "GASOLINE", "engine_year": 2020,
             "fuel_consumption_data": [{"date": "2026-01-10", "fuel_consumed": 10, "distance_traveled": None}]},
        ],
        "time_period": {"start_date": "2026-01-01T00:00:00.000Z", "end_date": "2026-01-31T00:00:00.000Z"},
        "include_indirect_emissions": True,
    }
    r = client.post("/ai/emissions/estimate", json=body, headers=AUTH)
    assert r.status_code == 200, r.text
    data = EmissionEstimateResponse(**r.json())
    expected = (310 * 2.68 + 10 * 2.31) * 1.2
    assert data.total_emissions["CO2"] == pytest.approx(expected, abs=0.05)
    assert data.emissions_by_vehicle["v1"]["vehicle_type"] == "TRUCK"
    assert len(data.daily_breakdown) == 31
    assert data.daily_breakdown[0]["date"] == "2026-01-01"
    assert sum(d["CO2"] for d in data.daily_breakdown) == pytest.approx(expected, abs=0.5)
    day10 = next(d for d in data.daily_breakdown if d["date"] == "2026-01-10")
    assert day10["active_vehicles"] == 2


def test_emissions_get_query_lists_and_reduction_plan(client):
    r = client.get("/ai/emissions/factors?fuel_types=DIESEL&fuel_types=ELECTRIC", headers=AUTH)
    assert r.status_code == 200
    assert set(r.json()) == {"DIESEL", "ELECTRIC"}
    r = client.post("/ai/emissions/reduction-plan", headers=AUTH, json={
        "current_emissions": {"CO2": 0}, "target_reduction_percentage": 0,
        "available_measures": [{"cost": 10, "reduction_potential": 5}], "time_horizon_years": 3,
    })
    assert r.status_code == 200, r.text


def test_unimplemented_endpoints_return_501(client):
    assert client.post("/ai/fuel/analyze", headers=AUTH).status_code == 501
    assert client.get("/ai/emissions/benchmarks", headers=AUTH).status_code == 501
    assert client.get("/ai/shifts/performance/metrics", headers=AUTH).status_code == 501
