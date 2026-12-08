import { FastifyInstance } from 'fastify';
import { rateLimitPreHandler } from '../middleware/gateway.middleware';
import { recordUsage } from '../services/metering.service';

export async function gatewayRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', rateLimitPreHandler);

  app.addHook('onResponse', async (req, reply) => {
    if (!req.apiClient) return;

    recordUsage({
      clientId: req.apiClient.clientId,
      endpoint: req.routeOptions.url || req.url,
      method: req.method,
      statusCode: reply.statusCode,
      allowed: reply.statusCode !== 429,
      latencyMs: Math.max(0, Date.now() - (req.gatewayStartMs ?? Date.now())),
      recordedAt: new Date(),
    });
  });

  app.get(
    '/v1/ping',
    {
      schema: {
        tags: ['Protected Gateway'],
        summary: 'Lightweight rate-limited endpoint (ideal for k6 throughput benchmarks)',
        security: [{ apiKey: [] }],
      },
    },
    async (req) => ({
      ok: true,
      client: req.apiClient!.name,
      plan: req.apiClient!.planCode,
      timestamp: new Date().toISOString(),
    })
  );

  app.get(
    '/v1/orders',
    {
      schema: {
        tags: ['Protected Gateway'],
        summary: 'Sample protected downstream resource',
        security: [{ apiKey: [] }],
      },
    },
    async (req) => ({
      client: req.apiClient!.name,
      plan: req.apiClient!.planCode,
      orders: [
        { id: 'ord_901', amount: 1499, currency: 'INR', status: 'paid' },
        { id: 'ord_902', amount: 2999, currency: 'INR', status: 'shipped' },
      ],
    })
  );
}