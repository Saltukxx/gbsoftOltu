from fastapi import FastAPI, Depends
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
import uvicorn
import os
from dotenv import load_dotenv

load_dotenv()

from routers import shifts, fuel, emissions
from utils.logger import logger
from utils.model_registry import get_model_registry
from utils.auth import verify_api_key


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting Oltu AI Service...")

    # Model artifacts are optional: on failure the predictors use heuristics.
    registry = get_model_registry()
    for name, loader in (("fuel model", registry.get_fuel_model),
                         ("emission forecaster", registry.get_emission_forecaster)):
        try:
            loader()
        except Exception as exc:
            logger.warning(f"Could not load {name}, using heuristic fallback: {exc}")

    logger.info("AI Service started")
    yield
    logger.info("Shutting down AI Service...")


app = FastAPI(
    title="Oltu Municipality AI Service",
    description="AI-powered optimization and prediction service for Oltu Municipality Platform",
    version="1.0.0",
    lifespan=lifespan
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://gbsoftt.com", "http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Authentication: see utils/auth.verify_api_key (bypassed only when
# AI_SERVICE_API_KEY is unset and ENVIRONMENT=development).
auth = [Depends(verify_api_key)]
app.include_router(shifts.router, prefix="/ai/shifts", tags=["Shift Optimization"], dependencies=auth)
app.include_router(fuel.router, prefix="/ai/fuel", tags=["Fuel Prediction"], dependencies=auth)
app.include_router(emissions.router, prefix="/ai/emissions", tags=["Emissions Estimation"], dependencies=auth)


@app.get("/")
async def root():
    return {
        "service": "Oltu Municipality AI Service",
        "version": "1.0.0",
        "status": "running",
        "endpoints": {
            "shifts": "/ai/shifts/",
            "fuel": "/ai/fuel/",
            "emissions": "/ai/emissions/",
            "health": "/health"
        }
    }


@app.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "service": "ai-service",
        "version": "1.0.0"
    }


if __name__ == "__main__":
    host = os.getenv("HOST", "0.0.0.0")
    port = int(os.getenv("PORT", 8000))
    debug = os.getenv("DEBUG", "true").lower() == "true"
    reload = os.getenv("RELOAD", "true").lower() == "true"

    uvicorn.run(
        "main:app",
        host=host,
        port=port,
        reload=reload,
        log_level="info" if not debug else "debug"
    )
