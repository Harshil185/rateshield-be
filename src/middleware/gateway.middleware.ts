import { FastifyReply, FastifyRequest } from 'fastify';
import { CachedClientAuth, resolveClientByApiKey } from '../services/client.service';
import { checkSlidingWindow } from '../services/rate-limiter.service';

declare module 'fastify' {
  interface FastifyRequest {
    apiClient?: CachedClientAuth;
    gatewayStartMs?: number;
  }
}

export async function rateLimitPreHandler(
  req: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  req.gatewayStartMs = Date.now();

  const rawKey = req.headers['x-api-key'];
  if (!rawKey || typeof rawKey !== 'string') {
    reply.code(401).send({ error: 'Missing x-api-key header' });
    return;
  }

  const client = await resolveClientByApiKey(rawKey);
  if (!client) {
    reply.code(401).send({ error: 'Invalid or revoked API key' });
    return;
  }

  req.apiClient = client;

  const decision = await checkSlidingWindow({
    clientId: client.clientId,
    limit: client.requestsLimit,
    windowSeconds: client.windowSeconds,
  });

  // Standard RFC / industry rate-limit headers on every response
  reply.header('X-RateLimit-Limit', decision.limit);
  reply.header('X-RateLimit-Remaining', decision.remaining);
  reply.header('X-RateLimit-Reset', decision.resetAtEpochSec);

  if (!decision.allowed) {
    reply.header('Retry-After', decision.retryAfterSeconds);
    reply.code(429).send({
      error: 'Too Many Requests',
      plan: client.planCode,
      limit: decision.limit,
      windowSeconds: client.windowSeconds,
      retryAfterSeconds: decision.retryAfterSeconds,
    });
    return;
  }
}