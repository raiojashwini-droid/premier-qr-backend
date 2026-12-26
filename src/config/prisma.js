import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis;

export const prisma =
  globalForPrisma.__premierBankQrPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.__premierBankQrPrisma = prisma;
}

export async function testPrismaConnection() {
  await prisma.$queryRaw`SELECT 1`;
  return true;
}

export async function disconnectPrisma() {
  await prisma.$disconnect();
}

export default prisma;
