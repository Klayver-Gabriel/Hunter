import 'reflect-metadata';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type http from 'node:http';
import { NestFactory } from '@nestjs/core';
import { readConfig } from './shared/config/env.config.js';
import { createPool } from './shared/infra/postgres-pool.provider.js';
import { StructuredLoggerService } from './shared/infra/structured-logger.service.js';
import { EVENT_BUS_PORT, type EventBusPort } from './shared/domain/ports.js';
import { createGoogleIdentity } from './modules/auth/google-identity.adapter.js';
import { AppModule } from './app.module.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function bootstrap(): Promise<void> {
  const logger = new StructuredLoggerService();
  const config = readConfig(process.env, { requireOAuth: true });
  const db = createPool(config.databaseUrl);
  await db.query('SELECT 1');

  const identity = await createGoogleIdentity(config);
  const webDistRoot =
    process.env.WEB_DIST_ROOT || path.resolve(__dirname, '../../web/dist');

  const app = await NestFactory.create(
    AppModule.forRoot({
      config,
      pool: db,
      managePoolLifecycle: true,
      logger,
      identity,
      webDistRoot
    }),
    {
      bodyParser: false,
      logger: ['error', 'warn']
    }
  );

  app.enableShutdownHooks();

  const events = app.get<EventBusPort>(EVENT_BUS_PORT);
  await events.start();

  const server = app.getHttpServer() as http.Server;
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.timeout = 20000;
  server.keepAliveTimeout = 5000;

  await app.listen(config.port, config.host);
  logger.info('api.started', {
    publicUrl: config.publicUrl,
    host: config.host,
    port: config.port,
    queueDriver: config.queue.driver,
    storageDriver: config.storage.driver
  });
}

bootstrap().catch(error => {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      event: 'api.bootstrap_failed',
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined
    })
  );
  process.exit(1);
});
