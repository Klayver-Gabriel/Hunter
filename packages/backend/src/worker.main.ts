import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { readConfig } from './shared/config/env.config.js';
import { createPool } from './shared/infra/postgres-pool.provider.js';
import { StructuredLoggerService } from './shared/infra/structured-logger.service.js';
import { WorkerModule } from './worker.module.js';

async function bootstrapWorker(): Promise<void> {
  const logger = new StructuredLoggerService();
  const config = readConfig(process.env, { requireOAuth: false });
  const db = createPool(config.databaseUrl);
  await db.query('SELECT 1');

  const app = await NestFactory.createApplicationContext(
    WorkerModule.forRoot({
      config,
      pool: db,
      managePoolLifecycle: true,
      logger
    }),
    {
      logger: ['error', 'warn']
    }
  );

  app.enableShutdownHooks();

  const shutdown = async (signal: string): Promise<void> => {
    logger.info('worker.shutdown_signal', { signal });
    await app.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  logger.info('worker.ready', {
    queueDriver: config.queue.driver,
    queueName: config.queue.queueName,
    dlqName: config.queue.dlqName,
    storageDriver: config.storage.driver
  });
}

bootstrapWorker().catch(error => {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      event: 'worker.bootstrap_failed',
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined
    })
  );
  process.exit(1);
});
