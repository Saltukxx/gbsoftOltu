import json
from pathlib import Path
from typing import List, Optional

import numpy as np
import pandas as pd
from utils.logger import logger

try:
    from xgboost import XGBRegressor
except Exception:  # pragma: no cover - xgboost optional in some envs
    XGBRegressor = None

try:
    from prophet import Prophet
    from prophet.serialize import model_to_json, model_from_json
except Exception:  # pragma: no cover
    Prophet = None
    model_to_json = model_from_json = None


# Single source of truth for the fuel model features (training AND inference).
# Vehicle types follow the backend Prisma enum; unknown types map to CAR.
FUEL_VEHICLE_TYPES = ["MOTORCYCLE", "CAR", "VAN", "AMBULANCE", "TRUCK", "FIRE_TRUCK", "HEAVY_MACHINERY"]
FUEL_TYPES = ["DIESEL", "GASOLINE", "ELECTRIC", "HYBRID"]
FUEL_FEATURE_NAMES = [
    "vehicle_age",
    "avg_daily_distance_km",
    "avg_speed_kmh",
    "maintenance_score",
    "traffic_factor",
    "vehicle_type_code",
    "fuel_type_code",
    "route_weight",
]


def vehicle_type_code(vehicle_type: str) -> int:
    value = (vehicle_type or "").upper()
    return FUEL_VEHICLE_TYPES.index(value) if value in FUEL_VEHICLE_TYPES else FUEL_VEHICLE_TYPES.index("CAR")


def fuel_type_code(fuel_type: str) -> int:
    value = (fuel_type or "").upper()
    return FUEL_TYPES.index(value) if value in FUEL_TYPES else FUEL_TYPES.index("DIESEL")


def build_fuel_features(
    age: float,
    avg_distance: float,
    avg_speed: float,
    maintenance: float,
    traffic: float,
    vehicle_type: str,
    fuel_type: str,
) -> List[float]:
    """Return the feature vector in FUEL_FEATURE_NAMES order."""
    route_weight = 1.25 if avg_speed < 30 else 0.95
    return [
        float(age),
        float(avg_distance),
        float(avg_speed),
        float(maintenance),
        float(traffic),
        float(vehicle_type_code(vehicle_type)),
        float(fuel_type_code(fuel_type)),
        route_weight,
    ]


class ModelRegistry:
    """
    Lazy-loading registry for ML artifacts used by the AI service.

    Models are trained on lightweight synthetic datasets so we can ship
    functional artifacts without depending on external APIs. Artifacts
    are cached under `models/artifacts` and re-used across restarts.
    """

    def __init__(self, artifacts_dir: Optional[Path] = None):
        self.artifacts_dir = artifacts_dir or Path(__file__).resolve().parent.parent / "models" / "artifacts"
        self.artifacts_dir.mkdir(parents=True, exist_ok=True)

        self._fuel_model_path = self.artifacts_dir / "fuel_xgb_v2.json"
        self._emission_model_path = self.artifacts_dir / "emission_prophet_v2.json"
        self._fuel_model: Optional["XGBRegressor"] = None
        self._emission_model: Optional["Prophet"] = None
        # Remember failed loads so requests fall back to heuristics instead of retrying.
        self._fuel_failed = False
        self._emission_failed = False

    def get_fuel_model(self) -> Optional["XGBRegressor"]:
        """Return a trained XGBoost regressor (train if missing)."""
        if XGBRegressor is None:
            logger.warning("XGBoost not available; falling back to heuristic predictor")
            return None

        if self._fuel_model is None and not self._fuel_failed:
            try:
                self._fuel_model = self._load_or_train_fuel_model()
            except Exception as exc:
                self._fuel_failed = True
                logger.warning("Fuel model unavailable, using heuristic predictor: %s", exc)

        return self._fuel_model

    def _load_or_train_fuel_model(self) -> "XGBRegressor":
        model = XGBRegressor(
            max_depth=4,
            n_estimators=80,
            eta=0.1,
            subsample=0.9,
            colsample_bytree=0.9,
            min_child_weight=2,
            reg_lambda=1.5
        )

        if self._fuel_model_path.exists():
            logger.info("Loading cached fuel model from %s", self._fuel_model_path)
            model.load_model(str(self._fuel_model_path))
        else:
            logger.info("Training synthetic fuel model artifact")
            X_train, y_train = self._generate_synthetic_fuel_dataset()
            model.fit(X_train, y_train)
            model.save_model(str(self._fuel_model_path))
            logger.info("Fuel model artifact saved → %s", self._fuel_model_path)

        n_features = getattr(model, "n_features_in_", len(FUEL_FEATURE_NAMES))
        if n_features != len(FUEL_FEATURE_NAMES):
            raise ValueError(f"fuel model expects {n_features} features, expected {len(FUEL_FEATURE_NAMES)}")
        return model

    def get_emission_forecaster(self) -> Optional["Prophet"]:
        """Return a Prophet forecaster for emission trends."""
        if Prophet is None:
            logger.warning("Prophet is not available; emission forecasts will be heuristic")
            return None

        if self._emission_model is None and not self._emission_failed:
            try:
                self._emission_model = self._load_or_train_emission_model()
            except Exception as exc:
                self._emission_failed = True
                logger.warning("Emission forecaster unavailable: %s", exc)

        return self._emission_model

    def _load_or_train_emission_model(self) -> "Prophet":
        if self._emission_model_path.exists():
            logger.info("Loading cached emission forecaster from %s", self._emission_model_path)
            with open(self._emission_model_path, "r", encoding="utf-8") as fh:
                return model_from_json(json.load(fh))
        else:
            logger.info("Training synthetic emission Prophet model")
            df = self._generate_synthetic_emission_frame()
            model = Prophet(
                weekly_seasonality=True,
                yearly_seasonality=True,
                changepoint_prior_scale=0.15,
                seasonality_mode="additive"
            )
            model.fit(df)
            with open(self._emission_model_path, "w", encoding="utf-8") as fh:
                json.dump(model_to_json(model), fh)
            logger.info("Emission model artifact saved → %s", self._emission_model_path)
            return model

    def forecast_emissions(self, days: int) -> Optional[pd.DataFrame]:
        """Convenience helper returning Prophet predictions for N days."""
        model = self.get_emission_forecaster()
        if model is None:
            return None

        future = model.make_future_dataframe(periods=days, freq="D", include_history=False)
        forecast = model.predict(future)
        return forecast[["ds", "yhat", "yhat_lower", "yhat_upper"]]

    def _generate_synthetic_fuel_dataset(self):
        """Create a reproducible synthetic dataset for training XGBoost."""
        rng = np.random.default_rng(42)

        records = []
        targets = []
        fuel_factors = {"DIESEL": 0.85, "GASOLINE": 1.0, "ELECTRIC": 0.15, "HYBRID": 0.6}

        for v_idx, v_type in enumerate(FUEL_VEHICLE_TYPES):
            for fuel in FUEL_TYPES:
                for age in range(1, 11):
                    for avg_distance in (35, 60, 90, 120):
                        for avg_speed in (25, 40, 55):
                            maintenance = rng.uniform(0, 1)
                            traffic = rng.uniform(0.5, 1.5)
                            features = build_fuel_features(
                                age, avg_distance, avg_speed, maintenance, traffic, v_type, fuel
                            )
                            route_weight = features[FUEL_FEATURE_NAMES.index("route_weight")]
                            consumption = (
                                avg_distance * 0.12 * fuel_factors[fuel] * traffic * route_weight
                                + age * 0.35
                                + (v_idx + 1) * 1.2
                                - maintenance * 3
                                + rng.normal(0, 2.5)
                            )
                            records.append(features)
                            targets.append(max(consumption, 2.0))

        return np.array(records, dtype=np.float32), np.array(targets, dtype=np.float32)

    def _generate_synthetic_emission_frame(self):
        """Generate multi-year weekly emission records for Prophet."""
        rng = np.random.default_rng(7)
        weeks = pd.date_range(start="2019-01-06", end="2024-12-29", freq="W")

        baseline = 5200
        downward_trend = np.linspace(0, 800, len(weeks))
        seasonal = 250 * np.sin(2 * np.pi * weeks.isocalendar().week.to_numpy(dtype=float) / 52)
        noise = rng.normal(0, 120, len(weeks))

        y = baseline - downward_trend + seasonal + noise
        df = pd.DataFrame({"ds": weeks, "y": y})
        return df


def get_model_registry() -> ModelRegistry:
    """Singleton accessor to avoid re-training models per request."""
    if not hasattr(get_model_registry, "_instance"):
        get_model_registry._instance = ModelRegistry()
    return get_model_registry._instance  # type: ignore[attr-defined]
