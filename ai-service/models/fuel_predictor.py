import math
import statistics
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional

import numpy as np

from schemas.fuel import FuelPredictionResponse, HistoricalFuelData, VehicleData
from utils.logger import logger
from utils.model_registry import build_fuel_features, get_model_registry

# Relative consumption per vehicle type / fuel type, used only by the heuristic fallback.
VEHICLE_TYPE_FACTORS = {
    "MOTORCYCLE": 0.3,
    "CAR": 1.0,
    "VAN": 1.2,
    "AMBULANCE": 1.2,
    "TRUCK": 1.5,
    "FIRE_TRUCK": 1.8,
    "HEAVY_MACHINERY": 2.0,
}
FUEL_TYPE_FACTORS = {"GASOLINE": 1.0, "DIESEL": 0.85, "ELECTRIC": 0.1, "HYBRID": 0.7}
HEURISTIC_BASE_LITERS_PER_DAY = 15.0


def parse_date(value: str) -> date:
    text = value.strip().replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(text).date()
    except ValueError:
        return date.fromisoformat(text[:10])


def _finite(value: Optional[float]) -> bool:
    return value is not None and math.isfinite(value)


class FuelPredictor:
    """
    Fuel consumption prediction for one vehicle.

    Daily consumption comes from (in this order):
    1. the vehicle's own history (mean litres per active day), when it has any;
    2. the XGBoost model (features from utils.model_registry.build_fuel_features);
    3. a simple vehicle/fuel-type heuristic if no model is available.
    External factors (weather, traffic, maintenance) then scale the daily value.
    """

    def __init__(self):
        self.registry = get_model_registry()

    async def predict_consumption(
        self,
        vehicle: VehicleData,
        historical_data: List[HistoricalFuelData],
        prediction_period: Dict[str, str],
        planned_routes: Optional[List[Dict[str, Any]]] = None,
        external_factors: Optional[Dict[str, Any]] = None,
    ) -> FuelPredictionResponse:
        if "start_date" not in prediction_period or "end_date" not in prediction_period:
            raise ValueError("prediction_period must contain start_date and end_date")
        start = parse_date(prediction_period["start_date"])
        end = parse_date(prediction_period["end_date"])
        if end < start:
            raise ValueError("prediction_period.end_date must not be before start_date")
        days = (end - start).days + 1

        daily_totals = self._daily_totals(historical_data)
        external_factor = self._external_factor(external_factors)

        if daily_totals:
            base_daily = statistics.fmean(daily_totals.values())
            method = "historical_average"
        else:
            base_daily, method = self._model_daily(vehicle, historical_data, planned_routes, external_factors, days)

        predicted_daily = max(0.0, base_daily * external_factor)
        predicted_total = predicted_daily * days

        # Confidence interval: from the spread of historical daily totals when
        # we have enough of them, otherwise a fixed relative band.
        if len(daily_totals) >= 2:
            std_total = statistics.pstdev(daily_totals.values()) * external_factor * math.sqrt(days)
            half_width = 1.96 * std_total
        else:
            half_width = predicted_total * (0.15 if method == "historical_average" else 0.25)
        confidence_interval = {
            "lower": round(max(0.0, predicted_total - half_width), 2),
            "upper": round(predicted_total + half_width, 2),
        }

        breakdown = {
            (start + timedelta(days=i)).isoformat(): round(predicted_daily, 2) for i in range(days)
        }

        efficiency_metrics = self._efficiency_metrics(historical_data, predicted_daily, days)
        km_per_liter = efficiency_metrics.get("overall_efficiency_km_per_liter", 0.0)

        cost_estimation = None
        price = (external_factors or {}).get("fuel_price_per_liter")
        if isinstance(price, (int, float)) and price >= 0:
            total_cost = predicted_total * price
            cost_estimation = {
                "total_cost": round(total_cost, 2),
                "daily_average": round(total_cost / days, 2),
            }
            if km_per_liter > 0:
                cost_estimation["cost_per_km"] = round(price / km_per_liter, 3)

        logger.info(
            "Fuel prediction vehicle=%s method=%s daily=%.2fL days=%d",
            vehicle.id, method, predicted_daily, days,
        )
        return FuelPredictionResponse(
            vehicle_id=vehicle.id,
            prediction_period=prediction_period,
            predicted_consumption=round(predicted_total, 2),
            consumption_breakdown=breakdown,
            confidence_interval=confidence_interval,
            efficiency_metrics=efficiency_metrics,
            recommendations=self._recommendations(vehicle, daily_totals, predicted_daily, external_factors),
            cost_estimation=cost_estimation,
        )

    @staticmethod
    def _daily_totals(historical_data: List[HistoricalFuelData]) -> Dict[str, float]:
        """Sum litres per calendar date (several routes may share a day)."""
        totals: Dict[str, float] = defaultdict(float)
        for item in historical_data:
            if _finite(item.fuel_consumed) and item.fuel_consumed > 0:
                try:
                    key = parse_date(item.date).isoformat()
                except ValueError:
                    key = item.date
                totals[key] += item.fuel_consumed
        return dict(totals)

    def _model_daily(
        self,
        vehicle: VehicleData,
        historical_data: List[HistoricalFuelData],
        planned_routes: Optional[List[Dict[str, Any]]],
        external_factors: Optional[Dict[str, Any]],
        days: int,
    ):
        distances = [h.distance_traveled for h in historical_data if _finite(h.distance_traveled) and h.distance_traveled > 0]
        planned_km = sum(
            float(r.get("distance_km", 0) or 0) for r in (planned_routes or []) if isinstance(r, dict)
        )
        if distances:
            avg_distance = statistics.fmean(distances)
        elif planned_km > 0:
            avg_distance = planned_km / days
        else:
            avg_distance = 50.0
        speeds = [h.avg_speed for h in historical_data if _finite(h.avg_speed) and h.avg_speed > 0]
        avg_speed = statistics.fmean(speeds) if speeds else 35.0
        maintenance = (external_factors or {}).get("maintenance_score", 0.5)
        if not isinstance(maintenance, (int, float)):
            maintenance = 0.5

        model = self.registry.get_fuel_model()
        if model is not None:
            features = build_fuel_features(
                age=self._vehicle_age(vehicle),
                avg_distance=avg_distance,
                avg_speed=avg_speed,
                maintenance=float(maintenance),
                traffic=1.0,  # traffic is applied once, via _external_factor
                vehicle_type=vehicle.vehicle_type,
                fuel_type=vehicle.fuel_type,
            )
            prediction = float(model.predict(np.array([features], dtype=np.float32))[0])
            if math.isfinite(prediction):
                return max(0.0, prediction), "xgboost"

        age_factor = 1.0 + self._vehicle_age(vehicle) * 0.02
        type_factor = VEHICLE_TYPE_FACTORS.get(vehicle.vehicle_type.upper(), 1.0)
        fuel_factor = FUEL_TYPE_FACTORS.get(vehicle.fuel_type.upper(), 1.0)
        return HEURISTIC_BASE_LITERS_PER_DAY * age_factor * type_factor * fuel_factor, "heuristic"

    @staticmethod
    def _vehicle_age(vehicle: VehicleData) -> int:
        return max(0, datetime.utcnow().year - vehicle.year)

    @staticmethod
    def _external_factor(external_factors: Optional[Dict[str, Any]]) -> float:
        if not external_factors:
            return 1.0
        factor = 1.0
        weather = external_factors.get("weather")
        factor *= {"rain": 1.1, "snow": 1.1, "extreme_cold": 1.15, "extreme_heat": 1.05}.get(weather, 1.0)
        factor *= {"low": 0.95, "medium": 1.0, "high": 1.15, "extreme": 1.25}.get(
            external_factors.get("traffic_level"), 1.0
        )
        factor *= {"overdue": 1.1, "recent": 0.95}.get(external_factors.get("maintenance_status"), 1.0)
        return factor

    @staticmethod
    def _efficiency_metrics(
        historical_data: List[HistoricalFuelData], predicted_daily: float, days: int
    ) -> Dict[str, float]:
        valid = [
            h for h in historical_data
            if _finite(h.fuel_consumed) and h.fuel_consumed > 0
            and _finite(h.distance_traveled) and h.distance_traveled > 0
        ]
        metrics: Dict[str, float] = {
            "predicted_daily_consumption_liters": round(predicted_daily, 2),
            "prediction_days": float(days),
            "historical_records_used": float(len(valid)),
        }
        if valid:
            per_record = [h.distance_traveled / h.fuel_consumed for h in valid]
            total_fuel = sum(h.fuel_consumed for h in valid)
            total_distance = sum(h.distance_traveled for h in valid)
            metrics["average_efficiency_km_per_liter"] = round(statistics.fmean(per_record), 2)
            metrics["overall_efficiency_km_per_liter"] = round(total_distance / total_fuel, 2)
            metrics["liters_per_100km"] = round(100 * total_fuel / total_distance, 2)
        return metrics

    def _recommendations(
        self,
        vehicle: VehicleData,
        daily_totals: Dict[str, float],
        predicted_daily: float,
        external_factors: Optional[Dict[str, Any]],
    ) -> List[str]:
        recommendations: List[str] = []
        age = self._vehicle_age(vehicle)
        if age > 10:
            recommendations.append("Consider vehicle replacement or major maintenance for better efficiency")
        elif age > 5:
            recommendations.append("Schedule comprehensive maintenance check to optimize fuel efficiency")
        if daily_totals:
            historical = statistics.fmean(daily_totals.values())
            if historical > 0 and predicted_daily > historical * 1.2:
                recommendations.append("Predicted daily consumption is more than 20% above the historical average")
        else:
            recommendations.append("No usable fuel history for this vehicle; prediction is model-based and less reliable")
        if (external_factors or {}).get("maintenance_status") == "overdue":
            recommendations.append("Overdue maintenance increases fuel consumption; schedule service")
        recommendations.extend([
            "Maintain steady driving speeds to improve fuel efficiency",
            "Regular tire pressure checks can save up to 3% in fuel consumption",
        ])
        return recommendations
