import { PrismaClient } from '@prisma/client';

const globalForPrisma = global;

let prisma;

if (process.env.NODE_ENV === 'production') {
  prisma = new PrismaClient();
} else {
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = new PrismaClient({
      log:
        process.env.NODE_ENV === 'development'
          ? ['query', 'error', 'warn']
          : ['error']
    });
  }
  prisma = globalForPrisma.prisma;
}

export default prisma;
