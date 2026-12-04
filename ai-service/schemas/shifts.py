from pydantic import BaseModel, Field, field_validator
from typing import List, Dict, Any, Optional, Union
from enum import Enum

class ShiftSlot(str, Enum):
    MORNING = "MORNING"
    AFTERNOON = "AFTERNOON"
    NIGHT = "NIGHT"

class EmployeeInput(BaseModel):
    id: str
    name: str
    skills: List[str] = Field(default_factory=list)
    # 0-100 scale. Legacy 0-5 values (<= 5) are scaled x20 by the validator.
    performance_score: float = Field(default=0, ge=0, le=100)
    max_hours_per_week: int = Field(default=40, ge=0, le=168)
    availability: Dict[str, List[str]] = Field(
        default_factory=dict,
        description=(
            "Available days and time slots, e.g., {'monday': ['morning', 'afternoon']}. "
            "An empty object means available for every slot."
        ),
    )

    @field_validator("skills", mode="before")
    @classmethod
    def _skills_default(cls, value: Any) -> Any:
        return [] if value is None else value

    @field_validator("availability", mode="before")
    @classmethod
    def _availability_default(cls, value: Any) -> Any:
        if value is None:
            return {}
        if isinstance(value, dict):
            return {str(k): (v if isinstance(v, list) else []) for k, v in value.items()}
        return value

    @field_validator("performance_score", mode="before")
    @classmethod
    def _performance_scale(cls, value: Any) -> Any:
        if value is None:
            return 0
        try:
            numeric = float(value)
        except (TypeError, ValueError):
            return value
        return numeric * 20 if 0 <= numeric <= 5 else numeric

class ShiftConstraint(BaseModel):
    max_hours_per_week: int = Field(default=40, ge=0, le=168)
    min_rest_hours: int = Field(default=12, ge=0, le=24)
    # 0 means "no limit"
    max_consecutive_days: int = Field(default=6, ge=0, le=7)
    required_skills: Optional[Dict[str, List[str]]] = Field(
        default=None,
        description="Required skills per shift slot (employee needs ANY of them), e.g., {'morning': ['driving', 'cleaning']}"
    )
    required_employees: Optional[Union[int, Dict[str, int]]] = Field(
        default=None,
        description="Employees needed per slot: an int for every slot, or per slot e.g. {'morning': 2}. Default 1."
    )

class ShiftGenerateRequest(BaseModel):
    employees: List[EmployeeInput]
    constraints: ShiftConstraint
    period: Dict[str, str] = Field(
        description="Period with start_date and end_date in ISO format"
    )
    optimize_for: str = Field(
        default="efficiency",
        description="Optimization target: 'efficiency', 'fairness', or 'cost'"
    )

class ShiftAssignment(BaseModel):
    employee_id: str
    employee_name: str
    day: str
    slot: ShiftSlot
    confidence: float = Field(ge=0, le=1)
    required_skills: Optional[List[str]] = None

class OptimizationMetrics(BaseModel):
    efficiency_score: float = Field(ge=0, le=1)
    fairness_score: float = Field(ge=0, le=1)
    constraint_violations: int = Field(ge=0)
    coverage_percentage: float = Field(ge=0, le=100)
    total_hours_assigned: int
    optimization_time_seconds: float

class ShiftGenerateResponse(BaseModel):
    schedule: List[ShiftAssignment]
    metrics: OptimizationMetrics
    violations: List[str] = Field(default_factory=list)
    recommendations: List[str] = Field(default_factory=list)
    alternative_solutions: Optional[List[Dict[str, Any]]] = None

class ShiftAnalyzeRequest(BaseModel):
    current_schedule: List[Dict[str, Any]]
    employees: List[EmployeeInput]
    constraints: ShiftConstraint

class ShiftAnalyzeResponse(BaseModel):
    analysis: Dict[str, Any]
    recommendations: List[str]
    efficiency_score: float
    potential_improvements: Dict[str, Any]
