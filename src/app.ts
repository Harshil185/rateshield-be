import Fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { prisma } from './config/prisma';
import { redis } from './config/redis';
import { adminRoutes } from './routes/admin.routes';
import { gatewayRoutes } from './routes/gateway.routes';
import { usageRoutes } from './routes/usage.routes';

export async function buildApp(): Promise<FastifyInstance> {
  const isDev = process.env.NODE_ENV !== 'production';

  const app = Fastify({
    logger: isDev
      ? {
          transport: {
            target: 'pino-pretty',
            options: { colorize: true, translateTime: 'HH:MM:ss' },
          },
        }
      : true,
  });

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors);

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'RateShield API',
        description:
          'Distributed API Gateway with atomic Redis Lua sliding-window rate limiting, SHA-256 API keys, and asynchronous PostgreSQL usage metering.',
        version: '1.0.0',
      },
      components: {
        securitySchemes: {
          apiKey: {
            type: 'apiKey',
            name: 'x-api-key',
            in: 'header',
          },
        },
      },
    },
  });

  await app.register(swaggerUi, { routePrefix: '/docs' });

  app.get('/', async (_req, reply) => reply.redirect('/docs'));

  app.get('/health', async (_req, reply) => {
    let postgresStatus = 'disconnected';
    let redisStatus = 'disconnected';

    try {
      await prisma.$queryRaw`SELECT 1`;
      postgresStatus = 'connected';
    } catch {
      postgresStatus = 'disconnected';
    }

    try {
      const pong = await redis.ping();
      if (pong === 'PONG') redisStatus = 'connected';
    } catch {
      redisStatus = 'disconnected';
    }

    const healthy = postgresStatus === 'connected' && redisStatus === 'connected';
    return reply.code(healthy ? 200 : 503).send({
      status: healthy ? 'ok' : 'degraded',
      postgres: postgresStatus,
      redis: redisStatus,
      uptime: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  await app.register(adminRoutes);
  await app.register(gatewayRoutes);
  await app.register(usageRoutes);

  return app;
}