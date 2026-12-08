import { FastifyBaseLogger } from 'fastify';
import { prisma } from '../config/prisma';

export interface UsageEventInput {
  clientId: string;
  endpoint: string;
  method: string;
  statusCode: number;
  allowed: boolean;
  latencyMs: number;
  recordedAt: Date;
}

const FLUSH_INTERVAL_MS = 10_000;
const MAX_BATCH_SIZE = 100;

let buffer: UsageEventInput[] = [];
let isFlushing = false;

export function recordUsage(event: UsageEventInput): void {
  buffer.push(event);
  if (buffer.length >= MAX_BATCH_SIZE) {
    void flushUsageBuffer();
  }
}

export async function flushUsageBuffer(log?: FastifyBaseLogger): Promise<number> {
  if (isFlushing || buffer.length === 0) return 0;

  isFlushing = true;
  const batch = buffer;
  buffer = [];

  try {
    const result = await prisma.usageMetric.createMany({ data: batch });
    log?.info({ flushedCount: result.count }, 'Flushed usage metrics batch to PostgreSQL');
    return result.count;
  } catch (err) {
    // Re-queue failed batch at the front so metrics aren't silently dropped
    buffer = [...batch, ...buffer].slice(0, 5000);
    log?.error(err, 'Failed to flush usage metrics batch');
    return 0;
  } finally {
    isFlushing = false;
  }
}

export function startMeteringFlusher(log: FastifyBaseLogger): () => Promise<void> {
  const timer = setInterval(() => {
    void flushUsageBuffer(log);
  }, FLUSH_INTERVAL_MS);

  log.info({ intervalMs: FLUSH_INTERVAL_MS }, 'Async usage metering flusher started');

  return async () => {
    clearInterval(timer);
    await flushUsageBuffer(log);
    log.info('Usage metering flusher stopped and final batch flushed');
  };
}