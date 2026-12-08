import { prisma } from '../config/prisma';

const DEFAULT_PLANS = [
  { code: 'FREE', name: 'Free Tier', requestsLimit: 10, windowSeconds: 60 },
  { code: 'PRO', name: 'Pro Tier', requestsLimit: 60, windowSeconds: 60 },
  { code: 'ENTERPRISE', name: 'Enterprise Tier', requestsLimit: 300, windowSeconds: 60 },
];

export async function ensureDefaultPlans(): Promise<void> {
  for (const plan of DEFAULT_PLANS) {
    await prisma.apiPlan.upsert({
      where: { code: plan.code },
      update: {},
      create: plan,
    });
  }
}

export async function listPlans() {
  return prisma.apiPlan.findMany({ orderBy: { requestsLimit: 'asc' } });
}

export async function createPlan(input: {
  code: string;
  name: string;
  requestsLimit: number;
  windowSeconds: number;
}) {
  return prisma.apiPlan.create({
    data: {
      code: input.code.toUpperCase(),
      name: input.name,
      requestsLimit: input.requestsLimit,
      windowSeconds: input.windowSeconds,
    },
  });
}