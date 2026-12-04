import Redis from 'ioredis';
import { logger } from '@/services/logger';

/**
 * Single shared Redis client for the whole backend
 * (auth sessions / token revocation, API keys, cache, websocket auth).
 *
 * REDIS_URL defaults to redis://localhost:6379 for local development;
 * docker compose sets it to the redis service.
 */
export const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

export const redis = new Redis(REDIS_URL, {
  // Keep retrying in the background with capped backoff
  retryStrategy: (times) => Math.min(times * 200, 5000),
  // Fail fast per command when Redis is unavailable instead of hanging requests
  maxRetriesPerRequest: 1,
  enableReadyCheck: true,
});

let lastErrorLog = 0;
// Guard: unit tests replace ioredis with plain mocks that have no event API
if (typeof redis.on === 'function') {
  redis.on('error', (error) => {
    // Throttle error logs while Redis is down
    const now = Date.now();
    if (now - lastErrorLog > 30000) {
      lastErrorLog = now;
      logger.warn('Redis connection error', { error: error.message, url: REDIS_URL.replace(/\/\/[^@]*@/, '//***@') });
    }
  });

  redis.on('ready', () => {
    logger.info('Redis connected');
  });

  redis.on('close', () => {
    logger.debug('Redis connection closed');
  });
}

export default redis;
