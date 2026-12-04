from typing import List, Optional

from fastapi import APIRouter, HTTPException, Query

from schemas.emissions import (
    EmissionEstimateRequest, EmissionEstimateResponse,
    CarbonFootprintRequest, CarbonFootprintResponse,
    EmissionReductionRequest, EmissionReductionResponse
)
from models.emission_estimator import EmissionEstimator
from utils.logger import logger

router = APIRouter()

emission_estimator = EmissionEstimator()


def _not_implemented(feature: str):
    raise HTTPException(status_code=501, detail=f"{feature} is not implemented")


def _handle(error: Exception, what: str):
    if isinstance(error, HTTPException):
        raise error
    if isinstance(error, ValueError):
        raise HTTPException(status_code=400, detail=str(error))
    logger.exception(f"Error in {what}: {error}")
    raise HTTPException(status_code=500, detail=f"{what} failed: {error}")


@router.post("/estimate", response_model=EmissionEstimateResponse)
async def estimate_emissions(request: EmissionEstimateRequest):
    """
    Estimate fleet emissions from reported fuel use (CO2/NOx/PM in kg),
    by vehicle, by fuel type and per day of the requested period.
    """
    try:
        result = await emission_estimator.estimate_emissions(
            vehicles=request.vehicles,
            time_period=request.time_period,
            emission_factors=request.emission_factors,
            include_indirect_emissions=request.include_indirect_emissions
        )
        logger.info(f"Emission estimation for {len(request.vehicles)} vehicles: {result.total_emissions['CO2']:.2f} kg CO2")
        return result
    except Exception as e:
        _handle(e, "Emission estimation")


@router.post("/carbon-footprint", response_model=CarbonFootprintResponse)
async def calculate_carbon_footprint(request: CarbonFootprintRequest):
    """Carbon footprint from the fleet plus the building/waste data provided."""
    try:
        return await emission_estimator.calculate_carbon_footprint(
            municipality_data=request.municipality_data,
            vehicle_fleet=request.vehicle_fleet,
            time_period=request.time_period,
            buildings_energy=request.buildings_energy,
            waste_management=request.waste_management
        )
    except Exception as e:
        _handle(e, "Carbon footprint calculation")


@router.post("/reduction-plan", response_model=EmissionReductionResponse)
async def create_emission_reduction_plan(request: EmissionReductionRequest):
    """Emission reduction plan with a simple cost-benefit analysis."""
    try:
        return await emission_estimator.create_reduction_plan(
            current_emissions=request.current_emissions,
            target_reduction_percentage=request.target_reduction_percentage,
            available_measures=request.available_measures,
            budget_constraint=request.budget_constraint,
            time_horizon_years=request.time_horizon_years
        )
    except Exception as e:
        _handle(e, "Reduction plan creation")


@router.get("/factors")
async def get_emission_factors(
    region: str = "turkey",
    fuel_types: Optional[List[str]] = Query(default=None)
):
    """Emission factors (kg per litre) for the requested fuel types."""
    try:
        return await emission_estimator.get_emission_factors(region=region, fuel_types=fuel_types)
    except Exception as e:
        _handle(e, "Emission factor lookup")


@router.get("/predictions/trends")
async def predict_emission_trends(
    years_ahead: int = Query(default=5, ge=1, le=30),
    scenarios: Optional[List[str]] = Query(default=None, description="baseline, optimistic, pessimistic")
):
    """Scenario projections; see `data_source` in the response."""
    try:
        return await emission_estimator.predict_emission_trends(
            years_ahead=years_ahead,
            scenarios=scenarios or ["baseline"]
        )
    except Exception as e:
        _handle(e, "Emission trend prediction")


# No real implementation behind these (no benchmark dataset, monitoring
# pipeline or report renderer); answer 501 instead of invented data.

@router.get("/benchmarks")
async def get_emission_benchmarks():
    _not_implemented("Emission benchmarks")


@router.post("/monitoring/setup")
async def setup_emission_monitoring():
    _not_implemented("Emission monitoring")


@router.get("/reports/sustainability")
async def generate_sustainability_report(
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
):
    _not_implemented("Sustainability reports")
