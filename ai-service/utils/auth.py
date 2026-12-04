import os
import secrets
from typing import Optional

from fastapi import HTTPException, Security, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

# auto_error=False: a missing header is handled below (dev bypass or 401),
# instead of FastAPI's default 403.
security = HTTPBearer(auto_error=False)


async def verify_api_key(
    credentials: Optional[HTTPAuthorizationCredentials] = Security(security),
) -> bool:
    """
    Bearer API key check for all /ai/* routes.

    - AI_SERVICE_API_KEY set: header must be `Authorization: Bearer <key>`, else 401.
    - Not set and ENVIRONMENT=development: authentication is bypassed.
    - Not set otherwise: 503 (service misconfigured).
    """
    api_key = os.getenv("AI_SERVICE_API_KEY")
    if not api_key:
        if os.getenv("ENVIRONMENT", "production").lower() == "development":
            return True
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI service not properly configured - missing API key",
        )

    if credentials is None or not secrets.compare_digest(credentials.credentials, api_key):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid API key",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return True
