import http from 'http';
import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './db/prisma';
import { initSocketIO } from './socket';
import { logger } from './utils/logger';

async function bootstrap() {
  const app = createApp();
  const server = http.createServer(app);
  const io = initSocketIO(server);

  server.listen(env.PORT, () => {
    logger.info('SPOT LMS Backend started', {
      port: env.PORT,
      env: env.NODE_ENV,
      storage: env.STORAGE_DRIVER,
      detoxifyHook: Boolean(env.DETOXIFY_SERVICE_URL),
    });
  });

  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    io.close();
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  logger.error('Fatal bootstrap error', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
