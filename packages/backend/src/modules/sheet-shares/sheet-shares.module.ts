import { Module } from '@nestjs/common';
import { SHEET_SHARE_REPOSITORY_PORT } from '../../shared/domain/ports.js';
import { PostgresSheetSharesRepository } from './postgres-sheet-shares.repository.js';
import { SheetSharesService } from './sheet-shares.service.js';
import { SheetSharesController } from './sheet-shares.controller.js';

@Module({
  providers: [
    PostgresSheetSharesRepository,
    { provide: SHEET_SHARE_REPOSITORY_PORT, useExisting: PostgresSheetSharesRepository },
    SheetSharesService
  ],
  exports: [SHEET_SHARE_REPOSITORY_PORT, SheetSharesService]
})
export class SheetSharesCoreModule {}

@Module({
  imports: [SheetSharesCoreModule],
  controllers: [SheetSharesController],
  exports: [SheetSharesCoreModule]
})
export class SheetSharesModule {}
