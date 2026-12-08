import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createPlan, listPlans } from '../services/plan.service';
import { createClient, listClients, revokeClient } from '../services/client.service';

const createPlanSchema = z.object({
  code: z.string().regex(/^[A-Z0-9_]{2,24}$/, 'Plan code must be uppercase letters/numbers'),
  name: z.string().min(2).max(60),
  requestsLimit: z.number().int().min(1).max(100000),
  windowSeconds: z.number().int().min(5).max(86400).default(60),
});

const createClientSchema = z.object({
  name: z.string().min(2).max(80),
  planCode: z.string().min(2).max(24).default('FREE'),
});

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  // GET /api/plans
  app.get(
    '/api/plans',
    {
      schema: {
        tags: ['Plans & Clients'],
        summary: 'List all rate-limit plans (FREE, PRO, ENTERPRISE, and custom)',
      },
    },
    async () => listPlans()
  );

  // POST /api/plans
  app.post(
    '/api/plans',
    {
      schema: {
        tags: ['Plans & Clients'],
        summary: 'Create a custom rate-limit plan',
        body: {
          type: 'object',
          required: ['code', 'name', 'requestsLimit'],
          properties: {
            code: { type: 'string', examples: ['BURST_TEST'] },
            name: { type: 'string', examples: ['Burst Test Tier'] },
            requestsLimit: { type: 'number', examples: [5] },
            windowSeconds: { type: 'number', examples: [30] },
          },
        },
      },
    },
    async (req, reply) => {
      const parsed = createPlanSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Validation failed', details: parsed.error.issues });
      }
      try {
        const plan = await createPlan(parsed.data);
        return reply.code(201).send(plan);
      } catch {
        return reply.code(409).send({ error: `Plan "${parsed.data.code}" already exists` });
      }
    }
  );

  // POST /api/clients
  app.post(
    '/api/clients',
    {
      schema: {
        tags: ['Plans & Clients'],
        summary: 'Provision an API client and generate a SHA-256 hashed rs_live_ API key',
        body: {
          type: 'object',
          required: ['name'],
          properties: {
            name: { type: 'string', examples: ['Mobile App Client'] },
            planCode: { type: 'string', examples: ['FREE'] },
          },
        },
      },
    },
    async (req, reply) => {
      const parsed = createClientSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Validation failed', details: parsed.error.issues });
      }

      const client = await createClient(parsed.data);
      if (!client) {
        return reply.code(404).send({ error: `Plan "${parsed.data.planCode}" not found` });
      }

      return reply.code(201).send(client);
    }
  );

  // GET /api/clients
  app.get(
    '/api/clients',
    {
      schema: {
        tags: ['Plans & Clients'],
        summary: 'List all API clients with masked key prefixes and assigned plans',
      },
    },
    async () => listClients()
  );

  // PATCH /api/clients/:clientId/revoke
  app.patch<{ Params: { clientId: string } }>(
    '/api/clients/:clientId/revoke',
    {
      schema: {
        tags: ['Plans & Clients'],
        summary: 'Revoke an API client key and immediately evict it from Redis cache',
        params: {
          type: 'object',
          properties: { clientId: { type: 'string' } },
        },
      },
    },
    async (req, reply) => {
      const result = await revokeClient(req.params.clientId);
      if (!result) {
        return reply.code(404).send({ error: 'API client not found' });
      }
      return result;
    }
  );
}