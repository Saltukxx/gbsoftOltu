import calendar
import re
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple

from schemas.emissions import (
    CarbonFootprintResponse,
    EmissionEstimateResponse,
    EmissionFactor,
    EmissionReductionResponse,
    VehicleEmissionData,
)
from utils.logger import logger
from utils.model_registry import get_model_registry

# Upstream (well-to-tank) share added to CO2 when include_indirect_emissions is set.
INDIRECT_CO2_MULTIPLIER = 1.2
NOX_GWP = 298


def _parse_day(value: str) -> date:
    text = value.strip().replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(text).date()
    except ValueError:
        return date.fromisoformat(text[:10])


def record_span(value: Any) -> Optional[Tuple[date, date]]:
    """
    Date range a fuel record covers. Accepts ISO dates/datetimes (one day),
    "YYYY-MM" (month), "YYYY-Qn" (quarter) and "YYYY" (year). None if unknown.
    """
    if value is None:
        return None
    text = str(value).strip()
    match = re.fullmatch(r"(\d{4})-Q([1-4])", text, re.IGNORECASE)
    if match:
        year, quarter = int(match.group(1)), int(match.group(2))
        first_month = 3 * (quarter - 1) + 1
        last_month = first_month + 2
        return date(year, first_month, 1), date(year, last_month, calendar.monthrange(year, last_month)[1])
    match = re.fullmatch(r"(\d{4})-(\d{2})", text)
    if match:
        year, month = int(match.group(1)), int(match.group(2))
        if 1 <= month <= 12:
            return date(year, month, 1), date(year, month, calendar.monthrange(year, month)[1])
        return None
    if re.fullmatch(r"\d{4}", text):
        year = int(text)
        return date(year, 1, 1), date(year, 12, 31)
    try:
        day = _parse_day(text)
        return day, day
    except ValueError:
        return None


def _fuel_liters(record: Dict[str, Any]) -> float:
    value = record.get("fuel_consumed")
    try:
        liters = float(value)
    except (TypeError, ValueError):
        return 0.0
    return liters if liters > 0 and liters != float("inf") else 0.0


def _distance_km(record: Dict[str, Any]) -> float:
    value = record.get("distance_traveled")
    try:
        km = float(value)
    except (TypeError, ValueError):
        return 0.0
    return km if km > 0 and km != float("inf") else 0.0


class EmissionEstimator:
    """Fleet emissions from fuel use with per-fuel emission factors (kg per litre)."""

    def __init__(self):
        self.default_emission_factors = {
            "DIESEL": EmissionFactor(fuel_type="DIESEL", co2_factor=2.68, nox_factor=0.015, pm_factor=0.0008, lifecycle_factor=3.15),
            "GASOLINE": EmissionFactor(fuel_type="GASOLINE", co2_factor=2.31, nox_factor=0.012, pm_factor=0.0005, lifecycle_factor=2.72),
            # Electric: per kWh-equivalent "litre" reported by the backend, Turkey grid mix.
            "ELECTRIC": EmissionFactor(fuel_type="ELECTRIC", co2_factor=0.45, nox_factor=0.0, pm_factor=0.0, lifecycle_factor=0.52),
            "HYBRID": EmissionFactor(fuel_type="HYBRID", co2_factor=1.50, nox_factor=0.008, pm_factor=0.0003, lifecycle_factor=1.85),
        }
        self.registry = get_model_registry()

    def _factor(self, fuel_type: str, custom: Optional[Dict[str, EmissionFactor]]) -> Optional[EmissionFactor]:
        key = (fuel_type or "").upper()
        if custom:
            normalized = {k.upper(): v for k, v in custom.items()}
            if key in normalized:
                return normalized[key]
        return self.default_emission_factors.get(key)

    async def estimate_emissions(
        self,
        vehicles: List[VehicleEmissionData],
        time_period: Dict[str, str],
        emission_factors: Optional[Dict[str, EmissionFactor]] = None,
        include_indirect_emissions: bool = False,
    ) -> EmissionEstimateResponse:
        if "start_date" not in time_period or "end_date" not in time_period:
            raise ValueError("time_period must contain start_date and end_date")
        start = _parse_day(time_period["start_date"])
        end = _parse_day(time_period["end_date"])
        if end < start:
            raise ValueError("time_period.end_date must not be before start_date")
        period_days = [start + timedelta(days=i) for i in range((end - start).days + 1)]
        co2_multiplier = INDIRECT_CO2_MULTIPLIER if include_indirect_emissions else 1.0

        totals = {"CO2": 0.0, "NOx": 0.0, "PM": 0.0}
        total_fuel = 0.0
        total_distance = 0.0
        by_vehicle: Dict[str, Dict[str, Any]] = {}
        by_fuel: Dict[str, Dict[str, float]] = {}
        daily: Dict[date, Dict[str, float]] = {d: {"CO2": 0.0, "NOx": 0.0, "PM": 0.0} for d in period_days}
        daily_vehicles: Dict[date, set] = defaultdict(set)

        for vehicle in vehicles:
            fuel_type = (vehicle.fuel_type or "").upper()
            factor = self._factor(fuel_type, emission_factors)
            liters = sum(_fuel_liters(r) for r in vehicle.fuel_consumption_data)
            km = sum(_distance_km(r) for r in vehicle.fuel_consumption_data)
            entry: Dict[str, Any] = {
                "CO2": 0.0, "NOx": 0.0, "PM": 0.0,
                "fuel_consumed": round(liters, 2),
                "vehicle_type": vehicle.vehicle_type,
                "fuel_type": fuel_type,
            }
            if factor is None:
                logger.warning("No emission factor for fuel type %s (vehicle %s)", fuel_type, vehicle.vehicle_id)
                entry["note"] = f"no emission factor for fuel type {fuel_type}"
                by_vehicle[vehicle.vehicle_id] = entry
                continue

            rates = {
                "CO2": factor.co2_factor * co2_multiplier,
                "NOx": factor.nox_factor or 0.0,
                "PM": factor.pm_factor or 0.0,
            }
            for gas, rate in rates.items():
                entry[gas] = round(liters * rate, 4 if gas != "CO2" else 2)
                totals[gas] += liters * rate
            by_vehicle[vehicle.vehicle_id] = entry
            total_fuel += liters
            total_distance += km

            fuel_entry = by_fuel.setdefault(fuel_type, {"CO2": 0.0, "NOx": 0.0, "PM": 0.0, "vehicle_count": 0})
            for gas, rate in rates.items():
                fuel_entry[gas] += liters * rate
            fuel_entry["vehicle_count"] += 1

            # Spread each record evenly over the days it covers inside the period
            # (or over the whole period when its date is unknown/outside).
            for record in vehicle.fuel_consumption_data:
                rec_liters = _fuel_liters(record)
                if rec_liters <= 0:
                    continue
                span = record_span(record.get("date"))
                days = period_days
                if span:
                    inside = [d for d in period_days if span[0] <= d <= span[1]]
                    days = inside or period_days
                share = rec_liters / len(days)
                for d in days:
                    for gas, rate in rates.items():
                        daily[d][gas] += share * rate
                    daily_vehicles[d].add(vehicle.vehicle_id)

        for fuel_entry in by_fuel.values():
            fuel_entry["CO2"] = round(fuel_entry["CO2"], 2)
            fuel_entry["NOx"] = round(fuel_entry["NOx"], 4)
            fuel_entry["PM"] = round(fuel_entry["PM"], 4)

        total_emissions = {
            "CO2": round(totals["CO2"], 2),
            "NOx": round(totals["NOx"], 4),
            "PM": round(totals["PM"], 4),
            "CO2_equivalent": round(totals["CO2"] + totals["NOx"] * NOX_GWP, 2),
        }
        daily_breakdown = [
            {
                "date": d.isoformat(),
                "CO2": round(values["CO2"], 2),
                "NOx": round(values["NOx"], 4),
                "PM": round(values["PM"], 4),
                "active_vehicles": len(daily_vehicles.get(d, ())),
            }
            for d, values in sorted(daily.items())
        ]

        n_vehicles = max(1, len(vehicles))
        benchmarks = {
            "fleet_co2_per_vehicle_kg": round(totals["CO2"] / n_vehicles, 2),
            "fleet_co2_per_vehicle_per_day_kg": round(totals["CO2"] / n_vehicles / len(period_days), 3),
            "average_co2_per_liter_kg": round(totals["CO2"] / total_fuel, 3) if total_fuel > 0 else 0.0,
            "co2_per_km_kg": round(totals["CO2"] / total_distance, 4) if total_distance > 0 else 0.0,
        }

        return EmissionEstimateResponse(
            estimation_period=time_period,
            total_emissions=total_emissions,
            emissions_by_vehicle=by_vehicle,
            emissions_by_fuel_type=by_fuel,
            daily_breakdown=daily_breakdown,
            benchmarks=benchmarks,
            reduction_potential=self._reduction_potential(total_emissions["CO2"]),
        )

    @staticmethod
    def _reduction_potential(co2: float) -> Dict[str, float]:
        """Rule-of-thumb reduction shares applied to the current CO2 (kg)."""
        return {
            "electrification_potential": round(co2 * 0.6, 2),
            "efficiency_improvements": round(co2 * 0.15, 2),
            "route_optimization": round(co2 * 0.1, 2),
            "behavioral_changes": round(co2 * 0.08, 2),
            "total_potential": round(co2 * 0.7, 2),
        }

    async def calculate_carbon_footprint(
        self,
        municipality_data: Dict[str, Any],
        vehicle_fleet: List[VehicleEmissionData],
        time_period: Dict[str, str],
        buildings_energy: Optional[Dict[str, float]] = None,
        waste_management: Optional[Dict[str, float]] = None,
    ) -> CarbonFootprintResponse:
        """Footprint from the provided data only; missing sectors count as 0."""
        vehicle = await self.estimate_emissions(vehicle_fleet, time_period, None, include_indirect_emissions=True)
        transport_kg = vehicle.total_emissions["CO2"]
        building_kg = float((buildings_energy or {}).get("total_kwh", 0)) * 0.45  # grid kg CO2/kWh
        waste_kg = float((waste_management or {}).get("total_tons", 0)) * 300  # kg CO2 per ton waste
        total_tons = (transport_kg + building_kg + waste_kg) / 1000

        breakdown = {
            "transportation": round(transport_kg / 1000, 2),
            "buildings": round(building_kg / 1000, 2),
            "waste": round(waste_kg / 1000, 2),
        }
        population = municipality_data.get("population")
        per_capita = total_tons / population if isinstance(population, (int, float)) and population > 0 else 0.0

        comparison: Dict[str, float] = {}
        targets = municipality_data.get("targets")
        if isinstance(targets, dict):
            for name, target in targets.items():
                if isinstance(target, (int, float)) and target > 0:
                    comparison[str(name)] = round(total_tons / target, 3)

        recommendations = [
            {"sector": "transportation", "measure": "Fleet electrification",
             "potential_reduction_tons": round(breakdown["transportation"] * 0.6, 2), "timeline": "3-5 years"},
            {"sector": "buildings", "measure": "Renewable energy transition",
             "potential_reduction_tons": round(breakdown["buildings"] * 0.8, 2), "timeline": "2-3 years"},
            {"sector": "waste", "measure": "Waste reduction and recycling",
             "potential_reduction_tons": round(breakdown["waste"] * 0.3, 2), "timeline": "1-2 years"},
        ]
        return CarbonFootprintResponse(
            total_carbon_footprint=round(total_tons, 2),
            breakdown_by_sector=breakdown,
            per_capita_emissions=round(per_capita, 3),
            comparison_with_targets=comparison,
            reduction_recommendations=recommendations,
            sustainability_score=round(min(100.0, max(0.0, 100 - per_capita * 20)), 1),
        )

    async def create_reduction_plan(
        self,
        current_emissions: Dict[str, float],
        target_reduction_percentage: float,
        available_measures: List[Dict[str, Any]],
        budget_constraint: Optional[float] = None,
        time_horizon_years: int = 5,
    ) -> EmissionReductionResponse:
        """Greedy selection of measures by reduction per cost until the target is met."""
        target_reduction = sum(current_emissions.values()) * (target_reduction_percentage / 100)

        def num(measure: Dict[str, Any], key: str) -> float:
            try:
                return float(measure.get(key, 0) or 0)
            except (TypeError, ValueError):
                return 0.0

        sorted_measures = sorted(
            available_measures,
            key=lambda m: num(m, "reduction_potential") / max(num(m, "cost"), 1),
            reverse=True,
        )
        recommended: List[Dict[str, Any]] = []
        total_cost = 0.0
        total_reduction = 0.0
        for index, measure in enumerate(sorted_measures):
            if total_reduction >= target_reduction and target_reduction > 0:
                break
            cost = num(measure, "cost")
            if budget_constraint is not None and total_cost + cost > budget_constraint:
                continue
            reduction = num(measure, "reduction_potential")
            recommended.append({
                **measure,
                "name": measure.get("name") or f"measure_{index + 1}",
                "priority": len(recommended) + 1,
                "cost_effectiveness": reduction / max(cost, 1),
            })
            total_cost += cost
            total_reduction += reduction
            if target_reduction <= 0:
                break

        timeline = [
            {
                "measure": m["name"],
                "start_year": i // 2 + 1,
                "duration_years": m.get("duration_years", 2),
                "budget_year_1": num(m, "cost") * 0.6,
                "budget_year_2": num(m, "cost") * 0.4,
            }
            for i, m in enumerate(recommended[:5])
        ]

        price_per_unit = 25  # monetary value per unit of reduction (assumed carbon price)
        annual_savings = total_reduction * price_per_unit
        cost_benefit = {
            "total_investment": total_cost,
            "annual_savings": annual_savings,
            "payback_period_years": total_cost / annual_savings if annual_savings > 0 else 0.0,
            "net_present_value": annual_savings * time_horizon_years - total_cost,
            "roi_percentage": ((annual_savings * time_horizon_years) / total_cost - 1) * 100 if total_cost > 0 else 0.0,
        }
        percentage_achieved = 100.0 if target_reduction <= 0 else min(100.0, total_reduction / target_reduction * 100)

        return EmissionReductionResponse(
            recommended_measures=recommended,
            projected_reduction={
                "year_1": round(total_reduction * 0.2, 2),
                "year_3": round(total_reduction * 0.6, 2),
                "year_5": round(total_reduction, 2),
                "percentage_achieved": round(percentage_achieved, 2),
            },
            implementation_timeline=timeline,
            cost_benefit_analysis=cost_benefit,
            monitoring_plan=[
                {"metric": "CO2 emissions", "frequency": "monthly", "method": "fuel consumption tracking",
                 "target": f"Reduce by {target_reduction_percentage}% over {time_horizon_years} years"},
                {"metric": "Cost savings", "frequency": "quarterly", "method": "budget analysis",
                 "target": f"Achieve ROI of {cost_benefit['roi_percentage']:.1f}%"},
            ],
            risk_assessment={
                "implementation_risks": [
                    {"risk": "Technology adoption", "probability": "medium", "impact": "medium"},
                    {"risk": "Budget overrun", "probability": "low", "impact": "high"},
                    {"risk": "Regulatory changes", "probability": "low", "impact": "medium"},
                ],
                "mitigation_strategies": [
                    "Phase implementation to reduce financial risk",
                    "Secure funding commitments before starting",
                    "Stay updated on regulatory developments",
                ],
            },
        )

    async def get_emission_factors(self, region: str, fuel_types: Optional[List[str]] = None) -> Dict[str, EmissionFactor]:
        factors = {}
        for fuel_type in [f.upper() for f in (fuel_types or list(self.default_emission_factors))]:
            base = self.default_emission_factors.get(fuel_type)
            if base:
                adjustment = 1.05 if region.lower() == "turkey" else 1.0
                factors[fuel_type] = EmissionFactor(
                    fuel_type=fuel_type,
                    co2_factor=round(base.co2_factor * adjustment, 4),
                    nox_factor=base.nox_factor,
                    pm_factor=base.pm_factor,
                    lifecycle_factor=base.lifecycle_factor,
                )
        return factors

    async def predict_emission_trends(self, years_ahead: int, scenarios: List[str]) -> Dict[str, Any]:
        """Scenario projections from the Prophet model (trained on synthetic data) or a -2%/yr baseline."""
        forecasts = self.registry.forecast_emissions(years_ahead * 365)
        yearly = None
        if forecasts is not None and not forecasts.empty:
            forecasts = forecasts.copy()
            forecasts["year"] = forecasts["ds"].dt.year
            yearly = forecasts.groupby("year")[["yhat", "yhat_lower", "yhat_upper"]].mean()

        adjustments = {"baseline": 1.0, "optimistic": 0.75, "pessimistic": 1.2}
        base_year = datetime.utcnow().year
        predictions: Dict[str, Any] = {}
        used_model = False
        for scenario in scenarios:
            factor = adjustments.get(scenario, 1.0)
            rows = []
            for offset in range(1, years_ahead + 1):
                year = base_year + offset
                if yearly is not None and year in yearly.index:
                    row = yearly.loc[year]
                    used_model = True
                    predicted, lower, upper = row["yhat"] * factor, row["yhat_lower"] * factor, row["yhat_upper"] * factor
                else:
                    predicted = 5000 * (1 - 0.02 * offset) * factor
                    lower, upper = predicted * 0.85, predicted * 1.15
                rows.append({
                    "year": year,
                    "predicted_emissions": round(float(predicted), 2),
                    "confidence_interval": {"lower": round(float(lower), 2), "upper": round(float(upper), 2)},
                })
            predictions[scenario] = {
                "scenario_description": f"{scenario.title()} scenario",
                "predictions": rows,
                "total_reduction_potential": round(rows[0]["predicted_emissions"] - rows[-1]["predicted_emissions"], 2) if rows else 0.0,
            }
        return {
            "prediction_horizon_years": years_ahead,
            "scenarios": predictions,
            "methodology": (
                "Prophet forecast with scenario multipliers" if used_model
                else "Fixed -2% per year baseline with scenario multipliers"
            ),
            "data_source": "synthetic data (not municipality measurements)",
            "last_updated": datetime.now().isoformat(),
        }
