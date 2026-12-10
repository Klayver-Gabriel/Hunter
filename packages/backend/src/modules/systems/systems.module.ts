import { Module } from '@nestjs/common';
import { SYSTEM_REPOSITORY_PORT } from '../../shared/domain/ports.js';
import { PostgresSystemsRepository } from './postgres-systems.repository.js';
import { SystemsService } from './systems.service.js';
import { SystemsController } from './systems.controller.js';

@Module({
  providers: [
    PostgresSystemsRepository,
    { provide: SYSTEM_REPOSITORY_PORT, useExisting: PostgresSystemsRepository },
    SystemsService
  ],
  exports: [SYSTEM_REPOSITORY_PORT, SystemsService]
})
export class SystemsCoreModule {}

@Module({
  imports: [SystemsCoreModule],
  controllers: [SystemsController],
  exports: [SystemsCoreModule]
})
export class SystemsModule {}
