import crypto from 'crypto';
import { redis } from '../config/redis';

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtEpochSec: number;
  retryAfterSeconds: number;
}

const SLIDING_WINDOW_LUA = `
  local key = KEYS[1]
  local now = tonumber(ARGV[1])
  local windowMs = tonumber(ARGV[2])
  local limit = tonumber(ARGV[3])
  local member = ARGV[4]

  local windowStart = now - windowMs

  -- 1. Remove timestamps outside the sliding window
  redis.call('ZREMRANGEBYSCORE', key, '-inf', windowStart)

  -- 2. Count remaining requests in the active window
  local currentCount = redis.call('ZCARD', key)

  if currentCount < limit then
    redis.call('ZADD', key, now, member)
    redis.call('PEXPIRE', key, windowMs)
    local remaining = limit - currentCount - 1
    local resetSec = math.ceil((now + windowMs) / 1000)
    return { 1, remaining, resetSec, 0 }
  else
    local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
    local oldestScore = tonumber(oldest[2]) or now
    local retryAfterMs = math.max(1000, (oldestScore + windowMs) - now)
    local retryAfterSec = math.ceil(retryAfterMs / 1000)
    local resetSec = math.ceil((oldestScore + windowMs) / 1000)
    redis.call('PEXPIRE', key, windowMs)
    return { 0, 0, resetSec, retryAfterSec }
  end
`;

export async function checkSlidingWindow(params: {
  clientId: string;
  limit: number;
  windowSeconds: number;
}): Promise<RateLimitDecision> {
  const { clientId, limit, windowSeconds } = params;
  const key = `ratelimit:${clientId}`;
  const nowMs = Date.now();
  const windowMs = windowSeconds * 1000;
  const member = `${nowMs}:${crypto.randomUUID()}`;

  const result = (await redis.eval(
    SLIDING_WINDOW_LUA,
    1,
    key,
    String(nowMs),
    String(windowMs),
    String(limit),
    member
  )) as [number, number, number, number];

  return {
    allowed: result[0] === 1,
    limit,
    remaining: result[1],
    resetAtEpochSec: result[2],
    retryAfterSeconds: result[3],
  };
}