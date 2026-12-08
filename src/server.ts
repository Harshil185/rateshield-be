import 'dotenv/config';
import { buildApp } from './app';
import { prisma } from './config/prisma';
import { redis } from './config/redis';

const PORT = Number(process.env.PORT) || 4003;

async function start() {
  const app = await buildApp();
  try {
    await prisma.$connect();
    await redis.ping();
    app.log.info('Connected to Neon PostgreSQL and Upstash Redis');

    const shutdown = async () => {
      await app.close();
      await prisma.$disconnect();
      redis.disconnect();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);

    await app.listen({ port: PORT, host: '0.0.0.0' });
  } catch (err) {
    app.log.error(err, 'Failed to start RateShield');
    process.exit(1);
  }
}

start();