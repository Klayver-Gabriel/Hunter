import {
  Inject,
  Injectable,
  Module,
  type DynamicModule,
  type OnApplicationShutdown,
  type OnModuleInit
} from '@nestjs/common';
import {
  OBJECT_STORAGE_PORT,
  SHEET_REPOSITORY_PORT,
  STRUCTURED_LOGGER,
  TASK_QUEUE_PORT,
  type ObjectStoragePort,
  type SheetRepositoryPort,
  type StructuredLoggerPort,
  type TaskQueuePort
} from './shared/domain/ports.js';
import { CoreInfraModule, type CoreInfraModuleOptions } from './shared/infra/infra.module.js';
import { S3ObjectStorageAdapter } from './shared/infra/s3-object-storage.adapter.js';
import { SheetsCoreModule } from './modules/sheets/sheets.module.js';
import {
  SheetArtifactCleanupHandler,
  SheetSnapshotSyncHandler
} from './modules/sheets/sheet-snapshot.handler.js';

@Injectable()
export class WorkerRuntime implements OnModuleInit, OnApplicationShutdown {
  constructor(
    @Inject(TASK_QUEUE_PORT) private readonly queue: TaskQueuePort,
    @Inject(OBJECT_STORAGE_PORT) private readonly storage: ObjectStoragePort,
    @Inject(STRUCTURED_LOGGER) private readonly logger: StructuredLoggerPort,
    @Inject(SheetSnapshotSyncHandler) private readonly snapshotSyncHandler: SheetSnapshotSyncHandler,
    @Inject(SheetArtifactCleanupHandler) private readonly artifactCleanupHandler: SheetArtifactCleanupHandler
  ) {}

  async onModuleInit(): Promise<void> {
    if (this.storage instanceof S3ObjectStorageAdapter) {
      await this.storage.ensureBucket();
    }
    this.queue.registerHandler(this.snapshotSyncHandler.taskType, this.snapshotSyncHandler);
    this.queue.registerHandler(this.artifactCleanupHandler.taskType, this.artifactCleanupHandler);
    await this.queue.startWorker();
    this.logger.info('worker.started', {
      handlers: [this.snapshotSyncHandler.taskType, this.artifactCleanupHandler.taskType]
    });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.queue.stopWorker();
    this.logger.info('worker.stopped');
  }
}

/**
 * Standalone Worker NestJS module.
 * Shares CoreInfraModule and domain/application modules (SheetsCoreModule),
 * without importing any HTTP controllers, guards, or HTTP lifecycle.
 */
export interface WorkerModuleOptions extends CoreInfraModuleOptions {
  sheetRepository?: SheetRepositoryPort;
}

@Module({})
export class WorkerModule {
  static forRoot(options: WorkerModuleOptions): DynamicModule {
    const customProviders = options.sheetRepository
      ? [
          { provide: SHEET_REPOSITORY_PORT, useValue: options.sheetRepository },
          SheetSnapshotSyncHandler,
          SheetArtifactCleanupHandler,
          WorkerRuntime
        ]
      : [WorkerRuntime];
    return {
      module: WorkerModule,
      imports: [
        CoreInfraModule.forRoot(options),
        ...(options.sheetRepository ? [] : [SheetsCoreModule])
      ],
      providers: customProviders,
      exports: [WorkerRuntime]
    };
  }
}
