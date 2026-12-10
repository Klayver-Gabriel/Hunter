import { Global, Module, type DynamicModule, type OnApplicationShutdown } from '@nestjs/common';
import type pg from 'pg';
import {
  APP_CONFIG,
  OBJECT_STORAGE_PORT,
  PG_POOL,
  RATE_LIMITER_PORT,
  STRUCTURED_LOGGER,
  TASK_QUEUE_PORT,
  type ObjectStoragePort,
  type RateLimiterPort,
  type StructuredLoggerPort,
  type TaskQueuePort
} from '../domain/ports.js';
import type { AppConfig } from '../config/env.config.js';
import { createPool } from './postgres-pool.provider.js';
import { StructuredLoggerService } from './structured-logger.service.js';
import { PostgresRateLimiter } from './rate-limiter.service.js';
import { BullMqTaskQueueAdapter } from './bullmq-queue.adapter.js';
import { MemoryTaskQueueAdapter } from './memory-queue.adapter.js';
import { S3ObjectStorageAdapter } from './s3-object-storage.adapter.js';
import { MemoryObjectStorageAdapter } from './memory-object-storage.adapter.js';

export interface CoreInfraModuleOptions {
  config: AppConfig;
  pool?: pg.Pool;
  logger?: StructuredLoggerPort;
  queue?: TaskQueuePort;
  storage?: ObjectStoragePort;
  rateLimiter?: RateLimiterPort;
  managePoolLifecycle?: boolean;
}

@Global()
@Module({})
export class CoreInfraModule implements OnApplicationShutdown {
  private static managedPool: pg.Pool | null = null;
  private static managedQueue: TaskQueuePort | null = null;

  static forRoot(options: CoreInfraModuleOptions): DynamicModule {
    const logger = options.logger ?? new StructuredLoggerService();
    const pool = options.pool ?? createPool(options.config.databaseUrl);
    if (!options.pool || options.managePoolLifecycle) {
      CoreInfraModule.managedPool = pool;
    }

    const queue: TaskQueuePort =
      options.queue ??
      (options.config.queue.driver === 'bullmq'
        ? new BullMqTaskQueueAdapter({
            redisUrl: options.config.queue.redisUrl,
            queueName: options.config.queue.queueName,
            dlqName: options.config.queue.dlqName,
            concurrency: options.config.queue.concurrency,
            defaultTimeoutMs: options.config.queue.defaultTimeoutMs,
            defaultAttempts: options.config.queue.defaultAttempts,
            defaultBackoffMs: options.config.queue.defaultBackoffMs,
            logger
          })
        : new MemoryTaskQueueAdapter({
            defaultTimeoutMs: options.config.queue.defaultTimeoutMs,
            defaultAttempts: options.config.queue.defaultAttempts,
            defaultBackoffMs: options.config.queue.defaultBackoffMs,
            logger
          }));
    CoreInfraModule.managedQueue = queue;

    const storage: ObjectStoragePort =
      options.storage ??
      (options.config.storage.driver === 's3'
        ? new S3ObjectStorageAdapter(options.config.storage)
        : new MemoryObjectStorageAdapter());

    const providers = [
      { provide: APP_CONFIG, useValue: options.config },
      { provide: PG_POOL, useValue: pool },
      { provide: STRUCTURED_LOGGER, useValue: logger },
      { provide: TASK_QUEUE_PORT, useValue: queue },
      { provide: OBJECT_STORAGE_PORT, useValue: storage },
      options.rateLimiter
        ? { provide: RATE_LIMITER_PORT, useValue: options.rateLimiter }
        : { provide: RATE_LIMITER_PORT, useClass: PostgresRateLimiter }
    ];

    return {
      module: CoreInfraModule,
      providers,
      exports: [
        APP_CONFIG,
        PG_POOL,
        STRUCTURED_LOGGER,
        TASK_QUEUE_PORT,
        OBJECT_STORAGE_PORT,
        RATE_LIMITER_PORT
      ]
    };
  }

  async onApplicationShutdown(): Promise<void> {
    if (CoreInfraModule.managedQueue) {
      const q = CoreInfraModule.managedQueue;
      CoreInfraModule.managedQueue = null;
      await q.close().catch(() => {});
    }
    if (CoreInfraModule.managedPool) {
      const p = CoreInfraModule.managedPool;
      CoreInfraModule.managedPool = null;
      await p.end().catch(() => {});
    }
  }
}
