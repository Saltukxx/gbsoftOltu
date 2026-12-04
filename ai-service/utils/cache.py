"""
Optional Redis JSON cache.

Disabled unless REDIS_URL is set AND the server answers PING on first use.
Currently not used by any endpoint (the old write-only employee/constraint
caches were removed); kept as a small helper for future read-through caching.
"""
import json
import os
from typing import Any, Optional

import redis.asyncio as redis

from utils.logger import logger


class CacheService:
    def __init__(self) -> None:
        self.redis_url = os.getenv("REDIS_URL")
        self.redis_client: Optional[redis.Redis] = None
        self.enabled = False
        self._checked = False

    async def _client(self) -> Optional[redis.Redis]:
        if not self._checked:
            self._checked = True
            if self.redis_url:
                try:
                    client = redis.from_url(self.redis_url, encoding="utf-8", decode_responses=True)
                    await client.ping()
                    self.redis_client = client
                    self.enabled = True
                    logger.info("Redis cache enabled")
                except Exception as e:
                    logger.warning(f"Redis unavailable, cache disabled: {e}")
        return self.redis_client if self.enabled else None

    async def get(self, key: str) -> Optional[Any]:
        client = await self._client()
        if client is None:
            return None
        try:
            value = await client.get(key)
            return json.loads(value) if value else None
        except Exception as e:
            logger.warning(f"Cache get error for key {key}: {e}")
            return None

    async def set(self, key: str, value: Any, ttl_seconds: int = 3600) -> bool:
        client = await self._client()
        if client is None:
            return False
        try:
            await client.setex(key, ttl_seconds, json.dumps(value, default=str))
            return True
        except Exception as e:
            logger.warning(f"Cache set error for key {key}: {e}")
            return False

    async def delete(self, key: str) -> bool:
        client = await self._client()
        if client is None:
            return False
        try:
            await client.delete(key)
            return True
        except Exception as e:
            logger.warning(f"Cache delete error for key {key}: {e}")
            return False

    async def close(self) -> None:
        if self.redis_client:
            await self.redis_client.close()


_cache_service: Optional[CacheService] = None


def get_cache_service() -> CacheService:
    global _cache_service
    if _cache_service is None:
        _cache_service = CacheService()
    return _cache_service
