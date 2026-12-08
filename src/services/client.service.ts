import crypto from 'crypto';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';

const AUTH_CACHE_TTL_SECONDS = 300; // 5 minutes

export interface CachedClientAuth {
  clientId: string;
  name: string;
  isActive: boolean;
  planCode: string;
  requestsLimit: number;
  windowSeconds: number;
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey.trim()).digest('hex');
}

export async function createClient(input: { name: string; planCode: string }) {
  const plan = await prisma.apiPlan.findUnique({
    where: { code: input.planCode.toUpperCase() },
  });
  if (!plan) {
    return null;
  }

  const rawKey = `rs_live_${crypto.randomBytes(16).toString('hex')}`;
  const keyHash = hashApiKey(rawKey);
  const keyPrefix = rawKey.slice(0, 14);

  const client = await prisma.apiClient.create({
    data: {
      name: input.name,
      keyPrefix,
      keyHash,
      planId: plan.id,
    },
    include: { plan: true },
  });

  return {
    id: client.id,
    name: client.name,
    apiKey: rawKey, // Shown ONCE on creation
    keyPrefix: client.keyPrefix,
    plan: {
      code: client.plan.code,
      requestsLimit: client.plan.requestsLimit,
      windowSeconds: client.plan.windowSeconds,
    },
    createdAt: client.createdAt,
  };
}

export async function listClients() {
  return prisma.apiClient.findMany({
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      keyPrefix: true,
      isActive: true,
      createdAt: true,
      plan: {
        select: { code: true, name: true, requestsLimit: true, windowSeconds: true },
      },
    },
  });
}

// Fast Redis Read-Through Cache for Gateway Auth
export async function resolveClientByApiKey(rawKey: string): Promise<CachedClientAuth | null> {
  const keyHash = hashApiKey(rawKey);
  const cacheKey = `auth:key:${keyHash}`;

  const cached = await redis.get(cacheKey);
  if (cached) {
    return JSON.parse(cached) as CachedClientAuth;
  }

  const client = await prisma.apiClient.findUnique({
    where: { keyHash },
    include: { plan: true },
  });

  if (!client || !client.isActive) {
    return null;
  }

  const payload: CachedClientAuth = {
    clientId: client.id,
    name: client.name,
    isActive: client.isActive,
    planCode: client.plan.code,
    requestsLimit: client.plan.requestsLimit,
    windowSeconds: client.plan.windowSeconds,
  };

  await redis.set(cacheKey, JSON.stringify(payload), 'EX', AUTH_CACHE_TTL_SECONDS);
  return payload;
}

// Active Cache Invalidation: revoking a key immediately removes it from Redis
export async function revokeClient(clientId: string) {
  const existing = await prisma.apiClient.findUnique({ where: { id: clientId } });
  if (!existing) return null;

  const updated = await prisma.apiClient.update({
    where: { id: clientId },
    data: { isActive: false },
  });

  await redis.del(`auth:key:${existing.keyHash}`);
  return { id: updated.id, name: updated.name, isActive: updated.isActive };
}