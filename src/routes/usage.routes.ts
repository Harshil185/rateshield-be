import { FastifyInstance } from 'fastify';
import { prisma } from '../config/prisma';
import { flushUsageBuffer } from '../services/metering.service';

export async function usageRoutes(app: FastifyInstance): Promise<void> {
  // GET /api/usage/summary — Global gateway usage & latency metrics
  app.get(
    '/api/usage/summary',
    {
      schema: {
        tags: ['Usage & Analytics'],
        summary: 'Get aggregated gateway traffic, 429 block rate, and average latency',
      },
    },
    async (req) => {
      await flushUsageBuffer(req.log);

      const [totals, blockedCount, byEndpoint] = await Promise.all([
        prisma.usageMetric.aggregate({
          _count: { id: true },
          _avg: { latencyMs: true },
        }),
        prisma.usageMetric.count({ where: { allowed: false } }),
        prisma.usageMetric.groupBy({
          by: ['endpoint', 'method'],
          _count: { id: true },
          _avg: { latencyMs: true },
        }),
      ]);

      const totalRequests = totals._count.id;
      const allowedRequests = totalRequests - blockedCount;

      return {
        totalRequests,
        allowedRequests,
        blockedRequests: blockedCount,
        blockRatePercent:
          totalRequests > 0 ? Number(((blockedCount / totalRequests) * 100).toFixed(2)) : 0,
        avgGatewayLatencyMs: Math.round(totals._avg.latencyMs ?? 0),
        byEndpoint: byEndpoint.map((row) => ({
          endpoint: row.endpoint,
          method: row.method,
          requests: row._count.id,
          avgLatencyMs: Math.round(row._avg.latencyMs ?? 0),
        })),
      };
    }
  );

  // GET /api/clients/:clientId/usage — Per-client billing & rate-limit breakdown
  app.get<{ Params: { clientId: string } }>(
    '/api/clients/:clientId/usage',
    {
      schema: {
        tags: ['Usage & Analytics'],
        summary: 'Get usage metrics and recent requests for a specific API client',
        params: {
          type: 'object',
          properties: { clientId: { type: 'string' } },
        },
      },
    },
    async (req, reply) => {
      await flushUsageBuffer(req.log);

      const client = await prisma.apiClient.findUnique({
        where: { id: req.params.clientId },
        select: { id: true, name: true, keyPrefix: true, plan: { select: { code: true } } },
      });

      if (!client) {
        return reply.code(404).send({ error: 'API client not found' });
      }

      const [total, blocked, recent] = await Promise.all([
        prisma.usageMetric.count({ where: { clientId: client.id } }),
        prisma.usageMetric.count({ where: { clientId: client.id, allowed: false } }),
        prisma.usageMetric.findMany({
          where: { clientId: client.id },
          orderBy: { recordedAt: 'desc' },
          take: 15,
          select: {
            endpoint: true,
            method: true,
            statusCode: true,
            allowed: true,
            latencyMs: true,
            recordedAt: true,
          },
        }),
      ]);

      return {
        client: {
          id: client.id,
          name: client.name,
          keyPrefix: client.keyPrefix,
          plan: client.plan.code,
        },
        totalRequests: total,
        allowedRequests: total - blocked,
        blockedRequests: blocked,
        recentRequests: recent,
      };
    }
  );
}