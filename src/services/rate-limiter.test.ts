import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';

type ClientService = typeof import('./client.service');
type PrismaConfig = typeof import('../config/prisma');
type RedisConfig = typeof import('../config/redis');

let hashApiKey: ClientService['hashApiKey'];
let prisma: PrismaConfig['prisma'];
let redis: RedisConfig['redis'];

before(async () => {
  process.env.REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
  process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://localhost:5432/test';

  const [clientService, prismaConfig, redisConfig] = await Promise.all([
    import('./client.service'),
    import('../config/prisma'),
    import('../config/redis'),
  ]);
  hashApiKey = clientService.hashApiKey;
  prisma = prismaConfig.prisma;
  redis = redisConfig.redis;
});

after(async () => {
  redis.disconnect();
  await prisma.$disconnect();
});

describe('RateShield API Key Hashing & Format', () => {
  it('produces deterministic SHA-256 hashes and trims accidental whitespace', () => {
    const rawKey = 'rs_live_9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c';
    const hash1 = hashApiKey(rawKey);
    const hash2 = hashApiKey(`  ${rawKey}  `);

    assert.equal(hash1.length, 64);
    assert.equal(hash1, hash2);
    assert.equal(hash1, crypto.createHash('sha256').update(rawKey).digest('hex'));
  });

  it('produces distinct hashes for different API keys', () => {
    const h1 = hashApiKey('rs_live_key_alpha');
    const h2 = hashApiKey('rs_live_key_beta');
    assert.notEqual(h1, h2);
  });
});