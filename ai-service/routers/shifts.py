from fastapi import APIRouter, HTTPException

from schemas.shifts import (
    ShiftGenerateRequest, ShiftGenerateResponse,
    ShiftAnalyzeRequest, ShiftAnalyzeResponse,
)
from models.shift_optimizer import ShiftOptimizer
from utils.logger import logger

router = APIRouter()

shift_optimizer = ShiftOptimizer()


def _not_implemented(feature: str):
    raise HTTPException(status_code=501, detail=f"{feature} is not implemented")


@router.post("/generate", response_model=ShiftGenerateResponse)
async def generate_optimized_shifts(request: ShiftGenerateRequest):
    """
    Generate a shift schedule with the OR-Tools CP-SAT solver.

    Coverage is maximised first (uncovered slots are reported, never an error);
    weekly hours, rest time and consecutive-day limits are hard constraints.
    """
    if not request.employees:
        raise HTTPException(status_code=400, detail="At least one employee is required")
    try:
        logger.info(f"Generating shifts for {len(request.employees)} employees")
        return await shift_optimizer.optimize_shifts(
            employees=request.employees,
            constraints=request.constraints,
            period=request.period,
            optimize_for=request.optimize_for,
        )
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.exception(f"Error generating shifts: {e}")
        raise HTTPException(status_code=500, detail=f"Optimization failed: {e}")


@router.post("/analyze", response_model=ShiftAnalyzeResponse)
async def analyze_shift_schedule(request: ShiftAnalyzeRequest):
    """Check an existing schedule against the constraints and summarise its balance."""
    try:
        return await shift_optimizer.analyze_schedule(
            current_schedule=request.current_schedule,
            employees=request.employees,
            constraints=request.constraints,
        )
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.exception(f"Error analyzing shifts: {e}")
        raise HTTPException(status_code=500, detail=f"Analysis failed: {e}")


@router.get("/optimization-status/{task_id}")
async def get_optimization_status(task_id: str):
    _not_implemented("Asynchronous optimization tasks")


@router.post("/batch-optimize")
async def batch_optimize_multiple_periods():
    _not_implemented("Batch optimization")


@router.get("/constraints/validate")
async def validate_constraints(
    max_hours_per_week: int = 40,
    min_rest_hours: int = 12,
    max_consecutive_days: int = 6
):
    """Validate shift constraints against basic labour rules."""
    return shift_optimizer.validate_constraints({
        "max_hours_per_week": max_hours_per_week,
        "min_rest_hours": min_rest_hours,
        "max_consecutive_days": max_consecutive_days
    })


@router.get("/performance/metrics")
async def get_performance_metrics(period_days: int = 30):
    _not_implemented("Historical optimization metrics")
