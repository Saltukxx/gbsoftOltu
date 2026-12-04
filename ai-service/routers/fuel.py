from fastapi import APIRouter, HTTPException

from schemas.fuel import FuelPredictionRequest, FuelPredictionResponse
from models.fuel_predictor import FuelPredictor
from utils.logger import logger

router = APIRouter()

fuel_predictor = FuelPredictor()


def _not_implemented(feature: str):
    raise HTTPException(status_code=501, detail=f"{feature} is not implemented")


@router.post("/predict", response_model=FuelPredictionResponse)
async def predict_fuel_consumption(request: FuelPredictionRequest):
    """
    Predict fuel consumption for a vehicle over a period.

    Uses the vehicle's own history when available, otherwise the XGBoost
    model (or a heuristic), scaled by weather/traffic/maintenance factors.
    """
    try:
        return await fuel_predictor.predict_consumption(
            vehicle=request.vehicle,
            historical_data=request.historical_data,
            prediction_period=request.prediction_period,
            planned_routes=request.planned_routes,
            external_factors=request.external_factors
        )
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.exception(f"Error predicting fuel consumption: {e}")
        raise HTTPException(status_code=500, detail=f"Prediction failed: {e}")


# The endpoints below have no real implementation (no fleet data store or
# trained ranking/optimisation model in this service). They answer 501 instead
# of returning invented numbers.

@router.post("/analyze")
async def analyze_fuel_efficiency():
    _not_implemented("Fleet fuel efficiency analysis")


@router.post("/optimize")
async def optimize_fuel_usage():
    _not_implemented("Fuel usage optimization")


@router.get("/efficiency/rankings")
async def get_efficiency_rankings():
    _not_implemented("Efficiency rankings")


@router.get("/consumption/trends")
async def get_consumption_trends():
    _not_implemented("Consumption trends")


@router.post("/models/retrain")
async def retrain_prediction_models():
    _not_implemented("Model retraining")


@router.get("/models/performance")
async def get_model_performance():
    _not_implemented("Model performance metrics")
