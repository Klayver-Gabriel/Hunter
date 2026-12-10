import { Module } from '@nestjs/common';
import { SHEET_REPOSITORY_PORT } from '../../shared/domain/ports.js';
import { SystemsCoreModule } from '../systems/systems.module.js';
import { PostgresSheetsRepository } from './postgres-sheets.repository.js';
import { SheetsService } from './sheets.service.js';
import { SheetArtifactCleanupHandler, SheetSnapshotSyncHandler } from './sheet-snapshot.handler.js';
import { SheetsController } from './sheets.controller.js';

@Module({
  imports: [SystemsCoreModule],
  providers: [
    PostgresSheetsRepository,
    { provide: SHEET_REPOSITORY_PORT, useExisting: PostgresSheetsRepository },
    SheetsService,
    SheetSnapshotSyncHandler,
    SheetArtifactCleanupHandler
  ],
  exports: [
    SHEET_REPOSITORY_PORT,
    SheetsService,
    SheetSnapshotSyncHandler,
    SheetArtifactCleanupHandler
  ]
})
export class SheetsCoreModule {}

@Module({
  imports: [SheetsCoreModule],
  controllers: [SheetsController],
  exports: [SheetsCoreModule]
})
export class SheetsModule {}
